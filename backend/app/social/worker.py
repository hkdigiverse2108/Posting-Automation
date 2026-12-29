from datetime import datetime
import json
import logging
from os import getenv
from threading import Event, Thread

import httpx

from app.core.config import LIVE, POLL
from app.db.cache import acquire_lock, cache_bump, release_lock
from app.db.database import db, q
from app.db.mongo import async_sync_mongo, delete_old_logs
from app.social import ProviderError, now
from app.social.publish import publish

LOG_RETENTION_SECONDS = 14 * 86400


def claim():
    with db(True) as c:
        c.execute("DELETE FROM flows WHERE expires<?", (now(),))
        # A crashed or stalled request may have reached the network. Never replay automatically.
        c.execute(
            """UPDATE deliveries SET status='review',error='Worker interrupted. Verify the account before retrying.'
         WHERE status='publishing' AND updated<?""",
            (now() - 3600,),
        )
        row = c.execute(
            """SELECT d.* FROM posts p JOIN deliveries d ON d.post=p.id
            WHERE d.status='scheduled' AND p.due<=? AND NOT EXISTS
            (SELECT 1 FROM deliveries busy WHERE busy.account=d.account AND busy.status='publishing')
            ORDER BY p.due,d.id LIMIT 1""",
            (now(),),
        ).fetchone()
        if not row:
            return None
        c.execute(
            "UPDATE deliveries SET status='publishing',updated=? WHERE id=?",
            (now(), row["id"]),
        )
        account = c.execute(
            "SELECT * FROM accounts WHERE id=?", (row["account"],)
        ).fetchone()
        post = c.execute("SELECT * FROM posts WHERE id=?", (row["post"],)).fetchone()
        media = c.execute("SELECT * FROM media WHERE id=?", (post["media"],)).fetchone()
        post_dict = dict(post)
        raw_ids = post_dict.get("media_ids") or "[]"
        try:
            ids_list = json.loads(raw_ids) if isinstance(raw_ids, str) else list(raw_ids)
        except Exception:
            ids_list = []
        if not ids_list and post_dict.get("media"):
            ids_list = [post_dict["media"]]
        if ids_list:
            placeholders = ",".join("?" for _ in ids_list)
            mrows = {
                r["id"]: dict(r)
                for r in c.execute(
                    f"SELECT * FROM media WHERE id IN ({placeholders})", tuple(ids_list)
                ).fetchall()
            }
            post_dict["media_items"] = [mrows[mid] for mid in ids_list if mid in mrows]
        else:
            post_dict["media_items"] = []
        try:
            s_map = json.loads(post_dict.get("settings") or "{}")
            if not isinstance(s_map, dict):
                s_map = {}
        except Exception:
            s_map = {}
        post_dict["account_settings"] = (
            s_map.get(str(account["id"])) or s_map.get(account["id"]) or {}
        )
        return row["id"], dict(account), post_dict, dict(media) if media else None


def tick():
    job = claim()
    if not job:
        return False
    i, a, p, m = job
    lock_key = f"lock:delivery:{i}"
    if not acquire_lock(lock_key, ttl=300):
        return False
    error = remote = ""
    try:
        if not a["enabled"] or LIVE == bool(a["sandbox"]):
            raise ProviderError("Publishing mode or account changed. Check settings.")
        if a["sandbox"]:
            state = "simulated"
        else:
            with httpx.Client(timeout=httpx.Timeout(180, connect=15)) as client:
                state, remote = publish(client, a, p, m)
    except ProviderError as exc:
        state, error = "failed", str(exc)
    except Exception as exc:
        state, error = (
            "review",
            f"Unconfirmed response ({type(exc).__name__}). Check the destination before retrying.",
        )
    try:
        ts = now()
        cutoff = ts - LOG_RETENTION_SECONDS
        with db(True) as c:
            c.execute(
                "UPDATE deliveries SET status=?,remote=?,error=?,updated=? WHERE id=? AND status='publishing'",
                (state, str(remote), error, ts, i),
            )
            comp = c.execute(
                "SELECT name FROM companies WHERE id=?",
                (a["company"],),
            ).fetchone()
            company_name = comp["name"] if comp else ""
            from app.social.publish import build_release_url

            release_url = build_release_url(
                a.get("network", ""), str(remote), p.get("kind", "")
            )
            c.execute(
                """INSERT INTO logs(
                    delivery_id,post_id,post_title,kind,company_id,company_name,
                    account_id,account_name,network,status,remote,release_url,error,created_at
                ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (
                    i,
                    p["id"],
                    p.get("title", ""),
                    p.get("kind", ""),
                    a["company"],
                    company_name,
                    a["id"],
                    a.get("name", ""),
                    a.get("network", ""),
                    state,
                    str(remote),
                    release_url,
                    error,
                    ts,
                ),
            )
            c.execute("DELETE FROM logs WHERE created_at < ?", (cutoff,))
        delete_old_logs(cutoff)
        cache_bump("posts:v")
        async_sync_mongo()
        if (
            state in ("published", "simulated")
            and p.get("hrms_content_id")
            and (a.get("network") or "").lower() == "instagram"
        ):
            hrms_base = (getenv("HRMS_API_URL") or "").strip().rstrip("/")
            hrms_key = (getenv("HRMS_INTERNAL_API_KEY") or "").strip()
            if hrms_base and hrms_key:
                try:
                    from app.api.routes.hrms_sync import hrms_signed_headers

                    cb_path = f"/internal/cc/{p['hrms_content_id']}/mark-published"
                    ig_url = release_url if str(release_url or "").startswith("http") else (
                        str(remote) if str(remote or "").startswith("http") else ""
                    )
                    with httpx.Client(timeout=httpx.Timeout(10, connect=4)) as hclient:
                        hclient.post(
                            f"{hrms_base}{cb_path}",
                            headers=hrms_signed_headers("POST", cb_path, hrms_key),
                            json={
                                "instagram_link": ig_url,
                                "actual_posting_date": datetime.utcnow().strftime("%Y-%m-%d"),
                                "approval_status": "Published",
                                "note": f"Published on instagram ({a.get('name', '')})",
                            },
                        )
                except Exception:
                    logging.exception("Failed to notify HRMS mark-published")
    finally:
        release_lock(lock_key)
    return True


def start_workers():
    stop = Event()

    def loop():
        while not stop.is_set():
            try:
                if tick():
                    continue
            except Exception:
                logging.exception("Database worker error")
            stop.wait(POLL)

    threads = [Thread(target=loop, daemon=True) for _ in range(3)]
    for thread in threads:
        thread.start()

    def shutdown():
        stop.set()
        for thread in threads:
            thread.join(timeout=5)

    return shutdown
