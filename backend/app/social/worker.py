import logging
from threading import Event, Thread

import httpx

from app.core.config import LIVE, POLL
from app.db.cache import acquire_lock, cache_bump, release_lock
from app.db.database import db, q
from app.db.mongo import async_sync_mongo
from app.social import ProviderError, now
from app.social.publish import publish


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
        return row["id"], dict(account), dict(post), dict(media) if media else None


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
        q(
            "UPDATE deliveries SET status=?,remote=?,error=?,updated=? WHERE id=? AND status='publishing'",
            state,
            str(remote),
            error,
            now(),
            i,
        )
        cache_bump("posts:v")
        async_sync_mongo()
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
