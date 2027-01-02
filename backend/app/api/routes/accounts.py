import secrets

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse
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
    company: int = 0
    org: str = Field(default="", pattern=r"^[0-9]{0,25}$")
    name: str = Field(default="", max_length=80)
    invite: bool = False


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
    import json

    raw_companies = q("SELECT id,name,COALESCE(settings,'{}') as settings FROM companies WHERE id>0 ORDER BY name")[0]
    companies = []
    for comp in raw_companies:
        try:
            parsed_s = json.loads(comp.get("settings") or "{}")
            if not isinstance(parsed_s, dict):
                parsed_s = {}
        except Exception:
            parsed_s = {}
        companies.append({"id": comp["id"], "name": comp["name"], "settings": parsed_s})
    data = dict(
        companies=companies,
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


@router.put("/companies/{i}/settings")
def update_company_settings(i: int, b: dict, u=Depends(admin)):
    import json

    if i <= 0:
        raise HTTPException(400, "Invalid folder.")
    clean = {k: v for k, v in (b or {}).items() if isinstance(k, str)}
    rows = q(
        "UPDATE companies SET settings=? WHERE id=? RETURNING id",
        json.dumps(clean),
        i,
    )[0]
    if not rows:
        raise HTTPException(404, "Company not found.")
    cache_del("workspace")
    async_sync_mongo()
    return {"settings": clean}


@router.delete("/companies/{i}")
def remove(i: int, u=Depends(admin)):
    if i <= 0:
        raise HTTPException(400, "Cannot delete default group.")
    with db(True) as c:
        c.execute("UPDATE accounts SET company=0 WHERE company=?", (i,))
        c.execute("UPDATE media_info SET company=0 WHERE company=?", (i,))
        deleted = c.execute(
            "DELETE FROM companies WHERE id=? RETURNING id", (i,)
        ).fetchone()
    if not deleted:
        raise HTTPException(404, "Company not found.")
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
    if b.network not in NETWORKS or (
        b.company != 0 and not q("SELECT 1 FROM companies WHERE id=?", b.company)[0]
    ):
        raise HTTPException(400, "Choose a valid platform")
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
    return {"url": start(b.network, b.org, b.company, u["id"], invite=b.invite)}


def _public_result_html(title: str, message: str, ok: bool = True) -> HTMLResponse:
    import html

    color = "#15803d" if ok else "#b91c1c"
    bg = "#f0fdf4" if ok else "#fef2f2"
    border = "#86efac" if ok else "#fecaca"
    safe_title = html.escape(title)
    safe_msg = html.escape(message)
    return HTMLResponse(
        f"""<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{safe_title}</title>
<style>
body{{font-family:system-ui,-apple-system,sans-serif;background:#f7f4ec;color:#1c1917;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px}}
.box{{background:#fff;border:1px solid {border};border-radius:16px;padding:28px;max-width:440px;width:100%;box-shadow:0 12px 30px rgba(0,0,0,.08);text-align:center}}
.badge{{display:inline-block;padding:6px 12px;border-radius:999px;background:{bg};color:{color};font-weight:700;font-size:13px;margin-bottom:12px}}
h1{{margin:0 0 8px;font-size:20px}}
p{{margin:0;font-size:14px;opacity:.8;line-height:1.5}}
</style></head>
<body><div class="box"><div class="badge">{"Connected" if ok else "Connection Error"}</div><h1>{safe_title}</h1><p>{safe_msg}</p></div></body></html>"""
    )


def _save_discovered_accounts(company: int, network: str, items: list) -> list[str]:
    names: list[str] = []
    with db(True) as c:
        for ext, name, tok, exp, *rest in items:
            avatar = rest[0] if rest else ""
            c.execute(
                """INSERT INTO accounts(company,network,name,external,token,expires,sandbox,avatar) VALUES(?,?,?,?,?,?,0,?)
            ON CONFLICT(network,external) DO UPDATE SET token=excluded.token,expires=excluded.expires,avatar=excluded.avatar,enabled=1""",
                (company, network, name, ext, seal(tok), exp, avatar),
            )
            names.append(name)
    cache_del("workspace")
    async_sync_mongo()
    return names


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
    is_invite = bool(flow.get("invite"))
    if "verifier" not in flow or not LIVE:
        return (
            _public_result_html("Link expired", "This connection link has expired. Ask your admin for a new link.", False)
            if is_invite
            else RedirectResponse("/?connection=expired")
        )
    try:
        with httpx.Client(timeout=25) as client:
            items = list(discover(client, flow, code))
    except Exception as exc:
        import logging
        from urllib.parse import quote

        logging.exception("OAuth callback failed for %s: %s", flow.get("n"), exc)
        if is_invite:
            return _public_result_html("Connection failed", str(exc)[:160], False)
        reason = quote(str(exc)[:140])
        return RedirectResponse(f"/?connection=failed&reason={reason}")
    if not items:
        return (
            _public_result_html("No accounts found", "No pages or channels were returned. Make sure you granted access.", False)
            if is_invite
            else RedirectResponse("/?connection=empty")
        )
    if len(items) == 1:
        names = _save_discovered_accounts(flow["company"], flow["n"], items)
        if is_invite:
            return _public_result_html(
                f"{names[0]} connected!",
                "Your channel has been connected successfully. You can close this window now.",
                True,
            )
        from urllib.parse import quote

        return RedirectResponse("/?connected=1&name=" + quote(names[0]))
    key = secrets.token_urlsafe(32)
    q(
        "INSERT INTO flows VALUES(?,?,?,?)",
        key,
        row[0]["owner"],
        now() + 600,
        seal(dict(items=items, network=flow["n"], company=flow["company"], invite=is_invite)),
    )
    if is_invite:
        return RedirectResponse("/api/connect/select/" + key)
    return RedirectResponse("/?select=" + key)


@router.get("/connect/select/{key}")
def public_select_page(key: str):
    import html

    with db() as c:
        row = c.execute(
            "SELECT payload FROM flows WHERE id=? AND expires>=?",
            (key, now()),
        ).fetchone()
    data = unseal(row[0]) if row else {}
    if not data.get("items") or not data.get("invite") or not LIVE:
        return _public_result_html("Link expired", "This selection session has expired. Ask your admin for a new link.", False)
    rows_html = []
    for x in data["items"]:
        ext = html.escape(str(x[0]))
        name = html.escape(str(x[1]))
        avatar = html.escape(str(x[4])) if len(x) > 4 and x[4] else ""
        img = f'<img src="{avatar}" style="width:28px;height:28px;border-radius:50%;object-fit:cover">' if avatar else ""
        rows_html.append(
            f'<label style="display:flex;align-items:center;gap:10px;padding:10px;border:1px solid #e7e2d8;border-radius:10px;cursor:pointer">'
            f'<input type="checkbox" name="ids" value="{ext}">{img}<span style="font-weight:500">{name}</span></label>'
        )
    return HTMLResponse(
        f"""<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Choose accounts</title>
<style>
body{{font-family:system-ui,-apple-system,sans-serif;background:#f7f4ec;color:#1c1917;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px}}
.box{{background:#fff;border:1px solid #e7e2d8;border-radius:16px;padding:24px;max-width:460px;width:100%;box-shadow:0 12px 30px rgba(0,0,0,.08)}}
h1{{margin:0 0 14px;font-size:20px}}
.list{{display:flex;flex-direction:column;gap:8px;max-height:360px;overflow-y:auto;margin-bottom:16px}}
button{{width:100%;padding:12px;border:none;border-radius:10px;background:#1c1917;color:#fff;font-weight:600;font-size:14px;cursor:pointer}}
</style></head>
<body><form class="box" method="post" action="/api/connect/select/{html.escape(key)}">
<h1>Choose accounts to connect</h1>
<div class="list">{"".join(rows_html)}</div>
<button type="submit">Connect selected</button>
</form></body></html>"""
    )


@router.post("/connect/select/{key}")
async def public_select_submit(key: str, request: Request):
    form_data = await request.form()
    ids = [str(v) for v in form_data.getlist("ids")]
    with db(True) as c:
        row = c.execute(
            "SELECT payload FROM flows WHERE id=? AND expires>=?",
            (key, now()),
        ).fetchone()
        data = unseal(row[0]) if row else {}
        if not data.get("items") or not data.get("invite") or not LIVE:
            return _public_result_html("Link expired", "This selection session has expired.", False)
        chosen = [item for item in data["items"] if item[0] in ids]
        if not chosen:
            return _public_result_html("No account selected", "Go back and select at least one account.", False)
        c.execute("DELETE FROM flows WHERE id=?", (key,))
    names = _save_discovered_accounts(data["company"], data["network"], chosen)
    return _public_result_html(
        f"{len(names)} channel(s) connected!",
        "Your channels have been connected successfully. You can close this window now.",
        True,
    )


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


@router.get("/accounts/{i}/pinterest-boards")
def pinterest_boards(i: int, u=Depends(reader)):
    import httpx
    from app.social.oauth import bearer

    rows = q("SELECT * FROM accounts WHERE id=? AND network='pinterest'", i)[0]
    if not rows:
        raise HTTPException(404, "Pinterest account not found")
    acc = dict(rows[0])
    if acc.get("sandbox") or not acc.get("token"):
        return {"items": [{"id": "sandbox-board", "name": "Sandbox Board"}]}
    try:
        with httpx.Client(timeout=httpx.Timeout(12, connect=5)) as client:
            tok = bearer(client, acc)
            res = client.get(
                "https://api.pinterest.com/v5/boards",
                params={"page_size": 250},
                headers={"Authorization": "Bearer " + tok},
            )
            if res.status_code >= 400:
                raise HTTPException(502, f"Pinterest returned HTTP {res.status_code}")
            items = res.json().get("items") or []
            return {
                "items": [
                    {"id": str(b.get("id") or ""), "name": str(b.get("name") or "Board")}
                    for b in items
                    if b.get("id")
                ]
            }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(502, f"Could not load Pinterest boards: {exc}") from exc


@router.get("/accounts/{i}/avatar")
def account_avatar(i: int, u=Depends(reader)):
    import time
    from pathlib import Path
    import httpx
    from fastapi.responses import FileResponse
    from app.core.config import MEDIA
    from app.social.oauth import fetch_avatar

    rows = q("SELECT * FROM accounts WHERE id=?", i)[0]
    if not rows:
        raise HTTPException(404, "Account not found")
    acc = dict(rows[0])
    av_dir = MEDIA / "avatars"
    av_dir.mkdir(exist_ok=True, parents=True)
    cached = av_dir / f"{i}.jpg"
    if cached.is_file() and (time.time() - cached.stat().st_mtime) < 86400:
        return FileResponse(cached, media_type="image/jpeg")

    url = str(acc.get("avatar") or "").strip()
    img_bytes = b""
    try:
        with httpx.Client(follow_redirects=True, timeout=httpx.Timeout(10, connect=4)) as client:
            if url.startswith("http"):
                r = client.get(url)
                if r.status_code == 200 and (r.headers.get("content-type") or "").startswith("image/"):
                    img_bytes = r.content
            if not img_bytes and not acc.get("sandbox") and acc.get("token"):
                fresh_url = fetch_avatar(client, acc)
                if fresh_url and fresh_url.startswith("http"):
                    r2 = client.get(fresh_url)
                    if r2.status_code == 200 and (r2.headers.get("content-type") or "").startswith("image/"):
                        img_bytes = r2.content
                        with db(True) as c:
                            c.execute("UPDATE accounts SET avatar=? WHERE id=?", (fresh_url, i))
                        cache_del("workspace")
    except Exception:
        pass
    if img_bytes:
        cached.write_bytes(img_bytes)
        return FileResponse(cached, media_type="image/jpeg")
    if cached.is_file():
        return FileResponse(cached, media_type="image/jpeg")
    raise HTTPException(404, "Avatar unavailable")
