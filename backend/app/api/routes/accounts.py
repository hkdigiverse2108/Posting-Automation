import secrets

import httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field

from app.api.deps import admin, reader
from app.core.config import LIVE, MAX_MB, NETWORKS
from app.db.database import db, q
from app.db.cache import cache_get, cache_set, cache_del
from app.db.mongo import async_sync_mongo
from app.social import now, seal, unseal
from app.social.oauth import CALLBACK, discover, keys, start

router = APIRouter()


class Name(BaseModel):
    name: str = Field(min_length=1, max_length=80, pattern=r"\S")


class Connection(BaseModel):
    network: str
    company: int
    org: str = Field(default="", pattern=r"^[0-9]{0,25}$")
    name: str = Field(default="", max_length=80)


class Update(Name):
    company: int
    enabled: bool


_avatar_checked: set[int] = set()


def _backfill_missing_avatars(account_ids: list[int]) -> None:
    import httpx
    from app.db.database import db
    from app.social.oauth import fetch_avatar

    updated = False
    with httpx.Client(timeout=httpx.Timeout(10, connect=4)) as client:
        for acc_id in account_ids:
            try:
                with db() as c:
                    row = c.execute(
                        "SELECT * FROM accounts WHERE id=? AND COALESCE(avatar,'')=''",
                        (acc_id,),
                    ).fetchone()
                if not row:
                    continue
                url = fetch_avatar(client, dict(row))
                if url:
                    with db(True) as c:
                        c.execute("UPDATE accounts SET avatar=? WHERE id=?", (url, acc_id))
                    updated = True
            except Exception:
                pass
    if updated:
        cache_del("workspace")
        async_sync_mongo()


@router.get("/workspace")
def workspace(u=Depends(reader)):
    cached = cache_get("workspace")
    if cached is not None:
        return cached
    accounts = q(
        """SELECT id,name,network,company,enabled,sandbox,expires,COALESCE(avatar,'') as avatar FROM accounts ORDER BY name"""
    )[0]
    missing = [
        a["id"]
        for a in accounts
        if not a["avatar"] and not a["sandbox"] and a["id"] not in _avatar_checked
    ]
    if missing:
        import threading

        _avatar_checked.update(missing)
        threading.Thread(
            target=_backfill_missing_avatars, args=(missing,), daemon=True
        ).start()
    data = dict(
        companies=q("SELECT * FROM companies ORDER BY name")[0],
        accounts=accounts,
        ready=[n for n in NETWORKS if all(keys(n))],
        live=LIVE,
        limit=MAX_MB,
        callback=CALLBACK,
    )
    cache_set("workspace", data, ttl=30)
    return data


@router.post("/companies")
def add(b: Name, u=Depends(admin)):
    rows = q(
        "INSERT OR IGNORE INTO companies(name) VALUES(?) RETURNING id", b.name.strip()
    )[0]
    if not rows:
        raise HTTPException(409, "Company already exists")
    cache_del("workspace")
    async_sync_mongo()
    return rows[0]


@router.put("/companies/{i}")
def rename(i: int, b: Name, u=Depends(admin)):
    if not q(
        "UPDATE OR IGNORE companies SET name=? WHERE id=? RETURNING id",
        b.name.strip(),
        i,
    )[0]:
        raise HTTPException(409, "Company missing or duplicate name")
    cache_del("workspace")
    async_sync_mongo()


@router.delete("/companies/{i}")
def remove(i: int, u=Depends(admin)):
    if not q(
        "DELETE FROM companies WHERE id=? AND NOT EXISTS(SELECT 1 FROM accounts WHERE company=?) AND NOT EXISTS(SELECT 1 FROM media_info WHERE company=?) RETURNING id",
        i,
        i,
        i,
    )[0]:
        raise HTTPException(
            409, "Move all accounts and filed media out of this company first."
        )
    cache_del("workspace")
    async_sync_mongo()


@router.put("/accounts/{i}")
def update(i: int, b: Update, u=Depends(admin)):
    with db(True) as c:
        if (
            b.enabled
            and not c.execute(
                "SELECT 1 FROM accounts WHERE id=? AND (sandbox OR token IS NOT NULL)",
                (i,),
            ).fetchone()
        ):
            raise HTTPException(409, "Reconnect from the platform first.")
        if not c.execute("SELECT 1 FROM companies WHERE id=?", (b.company,)).fetchone():
            raise HTTPException(404, "Choose a company")
        if (
            not b.enabled
            and c.execute(
                "SELECT 1 FROM deliveries WHERE account=? AND status IN ('scheduled','publishing')",
                (i,),
            ).fetchone()
        ):
            raise HTTPException(
                409, "Cancel pending deliveries or wait for them to finish first."
            )
        c.execute(
            "UPDATE accounts SET name=?,company=?,enabled=?,token=CASE WHEN ? THEN token ELSE NULL END WHERE id=?",
            (b.name.strip(), b.company, b.enabled, b.enabled, i),
        )
    cache_del("workspace")
    async_sync_mongo()


@router.delete("/accounts/{i}")
def delete_account(i: int, u=Depends(admin)):
    with db(True) as c:
        if c.execute(
            "SELECT 1 FROM deliveries WHERE account=? AND status IN ('scheduled','publishing')",
            (i,),
        ).fetchone():
            raise HTTPException(
                409, "Cancel pending deliveries or wait for them to finish first."
            )
        for (tbl,) in c.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name!='accounts'"
        ).fetchall():
            try:
                c.execute(f"DELETE FROM {tbl} WHERE account=?", (i,))
            except Exception:
                pass
        c.execute("DELETE FROM accounts WHERE id=?", (i,))
    cache_del("workspace")
    async_sync_mongo()


class Regroup(BaseModel):
    previous: int
    company: int


@router.put("/accounts/{i}/company")
def regroup(i: int, b: Regroup, u=Depends(admin)):
    with db(True) as c:
        if not c.execute("SELECT 1 FROM companies WHERE id=?", (b.company,)).fetchone():
            raise HTTPException(404, "Company missing. Refresh and try again.")
        if not c.execute(
            "UPDATE accounts SET company=? WHERE id=? AND company=?",
            (b.company, i, b.previous),
        ).rowcount:
            raise HTTPException(409, "Account changed. Refresh and try again.")
    cache_del("workspace")
    async_sync_mongo()


@router.post("/connect")
def connect(b: Connection, u=Depends(admin)):
    if (
        b.network not in NETWORKS
        or not q("SELECT 1 FROM companies WHERE id=?", b.company)[0]
    ):
        raise HTTPException(400, "Choose a company and platform")
    if not LIVE:
        if not b.name.strip():
            raise HTTPException(400, "Enter an account name")
        q(
            "INSERT INTO accounts(company,network,name,external,sandbox) VALUES(?,?,?,?,1)",
            b.company,
            b.network,
            b.name.strip(),
            secrets.token_hex(16),
        )
        cache_del("workspace")
        return {}
    if not all(keys(b.network)):
        raise HTTPException(400, "Configure this provider in backend/.env first")
    return {"url": start(b.network, b.org, b.company, u["id"])}


@router.get("/connect/callback")
def callback(state: str = "", code: str = ""):
    row = q(
        "DELETE FROM flows WHERE id=? AND expires>=? RETURNING owner,payload",
        state,
        now(),
    )[0]
    if not row or not code:
        return RedirectResponse("/?connection=cancelled")
    flow = unseal(row[0]["payload"])
    if "verifier" not in flow or not LIVE:
        return RedirectResponse("/?connection=expired")
    try:
        with httpx.Client(timeout=25) as client:
            items = list(discover(client, flow, code))
    except Exception as exc:
        import logging
        from urllib.parse import quote

        logging.exception("OAuth callback failed for %s: %s", flow.get("n"), exc)
        reason = quote(str(exc)[:140])
        return RedirectResponse(f"/?connection=failed&reason={reason}")
    if not items:
        return RedirectResponse("/?connection=empty")
    key = secrets.token_urlsafe(32)
    q(
        "INSERT INTO flows VALUES(?,?,?,?)",
        key,
        row[0]["owner"],
        now() + 600,
        seal(dict(items=items, network=flow["n"], company=flow["company"])),
    )
    return RedirectResponse("/?select=" + key)


def selection(c, key, u):
    row = c.execute(
        "SELECT payload FROM flows WHERE id=? AND owner=? AND expires>=?",
        (key, u["id"], now()),
    ).fetchone()
    data = unseal(row[0]) if row else {}
    if not data.get("items") or not LIVE:
        raise HTTPException(400, "Session expired. Connect again.")
    return data


@router.get("/selection/{key}")
def options(key: str, u=Depends(admin)):
    with db() as c:
        data = selection(c, key, u)
        return {
            **data,
            "items": [
                [x[0], x[1], x[4] if len(x) > 4 else ""]
                for x in data["items"]
            ],
        }


@router.post("/selection/{key}")
def confirm(key: str, ids: list[str], u=Depends(admin)):
    with db(True) as c:
        data = selection(c, key, u)
        if (
            not ids
            or not c.execute(
                "SELECT 1 FROM companies WHERE id=?", (data["company"],)
            ).fetchone()
        ):
            raise HTTPException(400, "Select accounts or reconnect")
        for ext, name, tok, exp, *rest in data["items"]:
            if ext not in ids:
                continue
            avatar = rest[0] if rest else ""
            c.execute(
                """INSERT INTO accounts(company,network,name,external,token,expires,sandbox,avatar) VALUES(?,?,?,?,?,?,0,?)
            ON CONFLICT(network,external) DO UPDATE SET token=excluded.token,expires=excluded.expires,avatar=excluded.avatar,enabled=1""",
                (data["company"], data["network"], name, ext, seal(tok), exp, avatar),
            )
        c.execute("DELETE FROM flows WHERE id=?", (key,))
    cache_del("workspace")
    async_sync_mongo()
