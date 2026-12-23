import hmac
import time

import jwt
from fastapi import APIRouter, Depends, HTTPException, Response

from app.api.deps import me, public
from app.core.config import SECRET, SITE
from app.core.security import hp
from app.db.database import q
from app.schemas.models import Login

router = APIRouter()


@router.post("/login")
def login(b: Login, response: Response):
    r = q("SELECT * FROM users WHERE email=?", b.email.strip().lower())[0]
    saved = r[0]["password"] if r else "dummy$invalid"
    if not hmac.compare_digest(saved, hp(b.password, saved.split("$")[0])) or not r:
        raise HTTPException(401, "Wrong email or password")
    token = jwt.encode(
        {"sub": str(r[0]["id"]), "exp": int(time.time()) + 43200}, SECRET, "HS256"
    )
    response.set_cookie(
        "planner",
        token,
        httponly=True,
        secure=SITE.startswith("https://"),
        samesite="lax",
        max_age=43200,
    )
    return {"user": public(r[0])}


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie("planner")


@router.get("/me")
def whoami(u=Depends(me)):
    return u
