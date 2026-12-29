import json
import sqlite3

from fastapi import APIRouter, Depends, HTTPException

from app.api.deps import admin, public
from app.core.config import MODULES
from app.core.security import hp
from app.db.database import db, q
from app.db.mongo import async_sync_mongo
from app.schemas.models import Mods, Sub, SubUpdate

router = APIRouter()


@router.get("/subadmins")
def members(u=Depends(admin)):
    return [
        {**public(r), "active": bool(r.get("active", 1))}
        for r in q("SELECT * FROM users WHERE id<>? ORDER BY name", u["id"])[0]
    ]


@router.post("/subadmins")
def add(b: Sub, u=Depends(admin)):
    mods = MODULES if b.role == "admin" else MODULES & set(b.modules)
    try:
        q(
            "INSERT INTO users(name,email,title,password,role,modules) VALUES(?,?,?,?,?,?)",
            b.name.strip(),
            b.email.strip().lower(),
            b.title,
            hp(b.password),
            b.role,
            json.dumps(sorted(mods)),
        )
        async_sync_mongo()
    except sqlite3.IntegrityError:
        raise HTTPException(409, "That email is already used")


@router.put("/subadmins/{i}")
def access(i: int, b: Mods, u=Depends(admin)):
    q(
        "UPDATE users SET modules=? WHERE id=? AND role='sub'",
        json.dumps(sorted(MODULES & set(b.modules))),
        i,
    )
    async_sync_mongo()


@router.put("/subadmins/{i}/edit")
def edit_member(i: int, b: SubUpdate, u=Depends(admin)):
    mods = MODULES if b.role == "admin" else MODULES & set(b.modules)
    email = b.email.strip().lower()
    try:
        with db(True) as c:
            if not c.execute("SELECT 1 FROM users WHERE id=?", (i,)).fetchone():
                raise HTTPException(404, "Member not found")
            if b.password.strip():
                c.execute(
                    "UPDATE users SET name=?,email=?,title=?,role=?,modules=?,password=? WHERE id=?",
                    (
                        b.name.strip(),
                        email,
                        b.title.strip(),
                        b.role,
                        json.dumps(sorted(mods)),
                        hp(b.password),
                        i,
                    ),
                )
            else:
                c.execute(
                    "UPDATE users SET name=?,email=?,title=?,role=?,modules=? WHERE id=?",
                    (
                        b.name.strip(),
                        email,
                        b.title.strip(),
                        b.role,
                        json.dumps(sorted(mods)),
                        i,
                    ),
                )
        async_sync_mongo()
        return {"ok": True}
    except sqlite3.IntegrityError:
        raise HTTPException(409, "That email is already used")


@router.put("/subadmins/{i}/status")
def set_status(i: int, b: dict, u=Depends(admin)):
    active = 1 if b.get("active", True) else 0
    with db(True) as c:
        if not c.execute("SELECT 1 FROM users WHERE id=?", (i,)).fetchone():
            raise HTTPException(404, "Member not found")
        c.execute("UPDATE users SET active=? WHERE id=?", (active, i))
    async_sync_mongo()
    return {"active": bool(active)}


@router.delete("/subadmins/{i}")
def remove(i: int, u=Depends(admin)):
    with db(True) as c:
        if (
            i == u["id"]
            or not c.execute(
                "SELECT 1 FROM users WHERE id=? AND role='admin'", (u["id"],)
            ).fetchone()
        ):
            raise HTTPException(403, "Cannot remove yourself")
        c.execute("DELETE FROM users WHERE id=?", (i,))
    async_sync_mongo()
