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
from app.schemas.models import Login, SetupOwner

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
    _set_session_cookie(response, r[0]["id"])
    return {"user": public(r[0])}


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie("planner")


@router.get("/me")
def whoami(u=Depends(me)):
    return u
