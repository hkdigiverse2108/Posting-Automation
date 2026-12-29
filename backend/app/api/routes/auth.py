import hmac
import json
import time

import jwt
from fastapi import APIRouter, Depends, HTTPException, Response

from app.api.deps import me, public
from app.core.config import MODULES, SECRET, SITE
from app.core.security import hp
from app.db.cache import rate_limit_allow
from app.db.database import db, q
from app.db.mongo import async_sync_mongo
from app.schemas.models import ChangePassword, Login, ProfileUpdate, SetupOwner

router = APIRouter()


def _set_session_cookie(response: Response, user_id: int):
    token = jwt.encode(
        {"sub": str(user_id), "exp": int(time.time()) + 43200}, SECRET, "HS256"
    )
    response.set_cookie(
        "planner",
        token,
        httponly=True,
        secure=SITE.startswith("https://"),
        samesite="lax",
        max_age=43200,
    )


@router.get("/setup-status")
def setup_status():
    has_admin = bool(q("SELECT 1 FROM users WHERE role='admin' LIMIT 1")[0])
    return {"needsSetup": not has_admin}


@router.post("/setup")
def setup_owner(b: SetupOwner, response: Response):
    email = b.email.strip().lower()
    with db(True) as c:
        if c.execute("SELECT 1 FROM users WHERE role='admin' LIMIT 1").fetchone():
            raise HTTPException(409, "Workspace owner already exists")
        if c.execute("SELECT 1 FROM users WHERE email=? LIMIT 1", (email,)).fetchone():
            raise HTTPException(409, "Email already exists")
        cur = c.execute(
            "INSERT INTO users(name,email,title,password,role,modules) VALUES(?,?,?,?,?,?) RETURNING *",
            (
                b.name.strip(),
                email,
                "Owner",
                hp(b.password),
                "admin",
                json.dumps(sorted(MODULES)),
            ),
        )
        row = dict(cur.fetchone())
    async_sync_mongo()
    _set_session_cookie(response, row["id"])
    return {"user": public(row)}


@router.post("/login")
def login(b: Login, response: Response):
    email = b.email.strip().lower()
    if not rate_limit_allow(f"rl:login:{email}", limit=15, window_s=60):
        raise HTTPException(429, "Too many login attempts. Try again in a minute.")
    r = q("SELECT * FROM users WHERE email=?", email)[0]
    saved = r[0]["password"] if r else "dummy$invalid"
    if not hmac.compare_digest(saved, hp(b.password, saved.split("$")[0])) or not r:
        raise HTTPException(401, "Wrong email or password")
    if not r[0].get("active", 1):
        raise HTTPException(403, "Your account is inactive. Contact administrator.")
    _set_session_cookie(response, r[0]["id"])
    return {"user": public(r[0])}


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie("planner")


@router.get("/me")
def whoami(u=Depends(me)):
    return u


@router.put("/me/profile")
def update_profile(b: ProfileUpdate, u=Depends(me)):
    avatar = getattr(b, "avatar", None)
    with db(True) as c:
        if avatar is not None:
            row = c.execute(
                "UPDATE users SET name=?, title=?, avatar=? WHERE id=? RETURNING *",
                (b.name.strip(), b.title.strip(), avatar, u["id"]),
            ).fetchone()
        else:
            row = c.execute(
                "UPDATE users SET name=?, title=? WHERE id=? RETURNING *",
                (b.name.strip(), b.title.strip(), u["id"]),
            ).fetchone()
    if not row:
        raise HTTPException(404, "User not found")
    async_sync_mongo()
    return {"user": public(dict(row))}


@router.post("/me/password")
def change_password(b: ChangePassword, u=Depends(me)):
    if b.new_password != b.confirm_password:
        raise HTTPException(422, "New password and confirm password do not match.")
    rows = q("SELECT password FROM users WHERE id=?", u["id"])[0]
    if not rows:
        raise HTTPException(404, "User not found")
    saved = rows[0]["password"]
    if not hmac.compare_digest(saved, hp(b.old_password, saved.split("$")[0])):
        raise HTTPException(400, "Old password is incorrect.")
    q("UPDATE users SET password=? WHERE id=?", hp(b.new_password), u["id"])
    async_sync_mongo()
    return {"ok": True}
