import json

import jwt
from fastapi import Depends, HTTPException, Request

from app.core.config import SECRET
from app.db.database import q


def public(u):
    d = dict(u)
    return {k: d[k] for k in ("id", "name", "email", "title", "role")} | {
        "modules": json.loads(d["modules"]),
        "avatar": d.get("avatar", "") or "",
        "active": bool(d.get("active", 1)),
    }


def me(request: Request):
    try:
        uid = int(
            jwt.decode(
                request.cookies.get("planner", ""),
                SECRET,
                algorithms=["HS256"],
                options={"require": ["exp", "sub"]},
            )["sub"]
        )
    except (jwt.PyJWTError, ValueError, TypeError):
        raise HTTPException(401, "Please sign in again")
    rows = q("SELECT * FROM users WHERE id=?", uid)[0]
    if not rows:
        raise HTTPException(401, "Account removed")
    if not rows[0].get("active", 1):
        raise HTTPException(403, "Account is inactive. Contact administrator.")
    return public(rows[0])


def admin(u=Depends(me)):
    if u["role"] != "admin":
        raise HTTPException(403, "Admin only")
    return u


def need(*mods):
    def check(u=Depends(me)):
        if not set(mods) & set(u["modules"]):
            raise HTTPException(403, "No access")
        return u

    return check


reader = need("calendar", "publish")
editor = need("publish")
