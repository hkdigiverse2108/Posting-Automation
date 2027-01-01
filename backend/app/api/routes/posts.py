import hashlib
import json
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field

from app.api.deps import editor, reader
from app.core.config import LIVE
from app.db.cache import cache_bump, cache_get, cache_set, cache_version
from app.db.database import db, q
from app.db.mongo import async_sync_mongo
from app.db.search import predicate
from app.social import now

router = APIRouter()


class CustomDelivery(BaseModel):
    due: int | None = Field(None, gt=0, lt=32503680000)
    caption: str | None = Field(None, max_length=63206)


class Post(BaseModel):
    overrides: dict[int, CustomDelivery] = Field(default_factory=dict, max_length=50)
    title: str = Field(min_length=1, max_length=100, pattern=r"\S")
    caption: str = Field(default="", max_length=63206)
    kind: Literal["image", "reel", "story", "video", "text"]
    media: str | None = None
    accounts: list[int] = Field(max_length=50)
    due: int = Field(gt=0, lt=32503680000)
    privacy: Literal["private", "unlisted", "public"] = "private"
    kids: bool = False
    thumbnail: str = ""
    media_ids: list[str] = []
    settings: dict[int, dict] = Field(default_factory=dict)
    hrms_content_id: str = ""
    also_story: bool = False
    story_slides: Literal["first", "all"] = "first"
    action: Literal["draft", "schedule", "now"]
    revision: int = 0


def require(ok, msg):
    if not ok:
        raise HTTPException(422, msg)


def validate(b, m, a):
    network = a["network"]
    require(
        a["enabled"] and bool(a["sandbox"]) != LIVE and (a["sandbox"] or a["token"]),
        "Reconnect or remove inactive accounts.",
    )
    require(
        b.kind != "story" or network in ("instagram", "facebook"),
        "Stories require Instagram or Facebook.",
    )
    require(
        network != "youtube" or b.kind in ("video", "reel"), "YouTube requires a video."
    )
    require(
        network != "instagram" or b.kind != "text",
        "Instagram requires a photo or video.",
    )
    require(
        network != "pinterest" or b.kind in ("image", "reel", "video"),
        "Pinterest requires a photo or video.",
    )
    if b.kind != "story":
        limit = {
            "instagram": 2200,
            "linkedin": 3000,
            "x": 500,
            "youtube": 5000,
            "facebook": 63206,
            "pinterest": 500,
        }.get(network, 5000)
        label = {
            "x": "Threads",
            "instagram": "Instagram",
            "facebook": "Facebook",
            "linkedin": "LinkedIn",
            "youtube": "YouTube",
            "pinterest": "Pinterest",
        }.get(network, network)
        require(
            len(b.caption) <= limit, f"{label} accepts up to {limit} characters here."
        )
        if network == "youtube":
            require(
                len(b.caption.encode()) <= 5000
                and not set("<>") & set(b.caption + b.title),
                "YouTube requires up to 5000 bytes and no angle brackets.",
            )
    if m and not m["video"]:
        require(
            m["size"] <= ({"instagram": 8, "x": 5}.get(network, 20)) * 1024**2,
            "Image too large for this destination.",
        )
        if network == "instagram" and b.kind != "story":
            require(
                0.8 <= m["width"] / m["height"] <= 1.912,
                "Instagram feed photos need a 4:5 to 1.91:1 ratio.",
            )
    if m and m["video"]:
        if b.kind == "story":
            require(m["duration"] <= 60, "Use a story of 60 seconds or less.")
        if network == "x":
            require(m["duration"] <= 300, "Use a video up to 300 seconds for Threads.")
        if network == "instagram":
            require(3 <= m["duration"] <= 900, "Use a 3 to 900 second Instagram video.")


def editable(c, i, revision):
    post = c.execute("SELECT * FROM posts WHERE id=?", (i,)).fetchone()
    if not post:
        raise HTTPException(404, "Post missing")
    if (
        post["revision"] != revision
        or c.execute(
            "SELECT 1 FROM deliveries WHERE post=? AND status NOT IN ('draft','scheduled')",
            (i,),
        ).fetchone()
    ):
        raise HTTPException(
            409, "Post has changed or publishing has started. Reload and try again."
        )


def save(b, u, i=None):
    with db(True) as c:
        if i is not None:
            editable(c, i, b.revision)
        draft = b.action == "draft"
        due = now() if b.action == "now" else b.due
        require(
            set(b.overrides).issubset(b.accounts),
            "Custom settings require a selected account.",
        )
        require(draft or b.accounts, "Choose at least one destination.")
        m = c.execute("SELECT * FROM media WHERE id=?", (b.media,)).fetchone()
        require(not b.media or m, "Media missing")
        if b.kind == "text":
            require(not m, "Text posts cannot have media.")
        elif m:
            require(
                b.kind == "story" or bool(m["video"]) == (b.kind != "image"),
                "Select matching media.",
            )
        else:
            require(draft, "Upload a file before scheduling.")
        # Equal times and captions share one calendar card. Validate every target before writing.
        batches = {}
        if not b.accounts:
            batches[(due, b.caption)] = []
        for account in dict.fromkeys(b.accounts):
            a = c.execute("SELECT * FROM accounts WHERE id=?", (account,)).fetchone()
            require(a, "Account missing")
            override = b.overrides.get(account, CustomDelivery())
            require(
                b.action != "now" or override.due is None,
                "Clear custom times before posting now.",
            )
            when = override.due or due
            caption = b.caption if override.caption is None else override.caption
            require(
                b.action != "schedule" or when > now(),
                f"{a['name']} needs a future date and time.",
            )
            require(
                draft or b.kind != "text" or caption.strip(),
                f"Write post text for {a['name']}.",
            )
            validate(b.model_copy(update={"caption": caption, "due": when}), m, a)
            batches.setdefault((when, caption), []).append(account)
        thumb_raw = b.thumbnail or ""
        thumb_db = store_post_thumb_value(thumb_raw)
        settings_to_save = dict(b.settings or {})
        if b.also_story and b.kind != "story":
            settings_to_save["also_story"] = True
        ids = []
        for (when, caption), destinations in sorted(
            batches.items(), key=lambda item: item[0][0]
        ):
            data = (b.title.strip(), caption, b.kind, b.media, when, b.privacy, b.kids, thumb_db, json.dumps(b.media_ids), json.dumps(settings_to_save))
            if i is not None and not ids:
                post_id = i
                c.execute(
                    "UPDATE posts SET title=?,caption=?,kind=?,media=?,due=?,privacy=?,kids=?,thumbnail=?,media_ids=?,settings=?,revision=revision+1 WHERE id=?",
                    (*data, i),
                )
                c.execute("DELETE FROM deliveries WHERE post=?", (i,))
            else:
                post_id = c.execute(
                    "INSERT INTO posts(title,caption,kind,media,due,privacy,kids,thumbnail,media_ids,settings,owner,hrms_content_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                    (*data, u["id"], b.hrms_content_id),
                ).lastrowid
            ids.append(post_id)
            c.executemany(
                "INSERT INTO deliveries(post,account,status,updated) VALUES(?,?,?,?)",
                [
                    (post_id, a, "draft" if draft else "scheduled", now())
                    for a in destinations
                ],
            )
        if b.also_story and b.kind != "story" and b.media:
            story_accs = [
                c.execute("SELECT * FROM accounts WHERE id=?", (acc_id,)).fetchone()
                for acc_id in b.accounts
            ]
            story_accs = [a for a in story_accs if a and a["network"] in ("instagram", "facebook")]
            if story_accs:
                story_media_ids = (
                    list(dict.fromkeys(b.media_ids[:10]))
                    if b.story_slides == "all" and b.media_ids
                    else [b.media]
                )
                for slide_idx, sm_id in enumerate(story_media_ids):
                    sm_row = c.execute("SELECT * FROM media WHERE id=?", (sm_id,)).fetchone()
                    if not sm_row:
                        continue
                    story_batches: dict[int, list[int]] = {}
                    for sa in story_accs:
                        ov = b.overrides.get(sa["id"])
                        s_when = now() if b.action == "now" else ((ov.due if ov and ov.due else None) or b.due)
                        if c.execute(
                            """SELECT 1 FROM posts sp JOIN deliveries sd ON sd.post=sp.id
                               WHERE sp.kind='story' AND sp.media=? AND sp.due=? AND sd.account=? LIMIT 1""",
                            (sm_id, s_when, sa["id"]),
                        ).fetchone():
                            continue
                        s_check = b.model_copy(
                            update={"kind": "story", "media": sm_id, "caption": "", "due": s_when}
                        )
                        validate(s_check, sm_row, sa)
                        story_batches.setdefault(s_when, []).append(sa["id"])
                    slide_suffix = f" #{slide_idx + 1}" if len(story_media_ids) > 1 else ""
                    for s_when, s_dests in sorted(story_batches.items()):
                        sp_id = c.execute(
                            "INSERT INTO posts(title,caption,kind,media,due,privacy,kids,thumbnail,media_ids,settings,owner,hrms_content_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                            (
                                f"{b.title.strip()[:85]} (Story{slide_suffix})",
                                "",
                                "story",
                                sm_id,
                                s_when,
                                "private",
                                0,
                                "",
                                "[]",
                                "{}",
                                u["id"],
                                "",
                            ),
                        ).lastrowid
                        c.executemany(
                            "INSERT INTO deliveries(post,account,status,updated) VALUES(?,?,?,?)",
                            [
                                (sp_id, a_id, "draft" if draft else "scheduled", now())
                                for a_id in s_dests
                            ],
                        )
    if i is None and thumb_db:
        _save_thumbnail_to_library(b.title, thumb_db, b.accounts[0] if b.accounts else 0)
    return {"id": ids[0], "ids": ids, "due": min(batches)[0]}


def _thumb_dir():
    from app.core.config import MEDIA

    d = MEDIA / "post_thumbs"
    d.mkdir(exist_ok=True, parents=True)
    return d


def store_post_thumb_value(raw: str) -> str:
    s = (raw or "").strip()
    if not s:
        return ""
    if s.startswith("/api/post-thumbs/"):
        return "file:" + s.split("/api/post-thumbs/", 1)[1].split("?", 1)[0]
    if s.startswith("file:"):
        return s
    if s.startswith("data:image/") and ";base64," in s:
        import base64
        import hashlib

        head, b64 = s.split(";base64,", 1)
        ctype = head.split(":", 1)[1].lower()
        ext = ".png" if "png" in ctype else ".webp" if "webp" in ctype else ".jpg"
        raw_bytes = base64.b64decode(b64)
        fname = hashlib.sha256(raw_bytes).hexdigest()[:24] + ext
        dest = _thumb_dir() / fname
        if not dest.exists():
            dest.write_bytes(raw_bytes)
        return "file:" + fname
    return s


def read_post_thumb_bytes(thumb_val: str) -> tuple[str, bytes] | None:
    s = (thumb_val or "").strip()
    if not s:
        return None
    if s.startswith("/api/post-thumbs/"):
        s = "file:" + s.split("/api/post-thumbs/", 1)[1].split("?", 1)[0]
    if s.startswith("file:"):
        fname = Path(s[5:]).name
        p = _thumb_dir() / fname
        if not p.is_file():
            return None
        ext = p.suffix.lower()
        ctype = "image/png" if ext == ".png" else "image/webp" if ext == ".webp" else "image/jpeg"
        return ctype, p.read_bytes()
    if s.startswith("data:image/") and ";base64," in s:
        import base64

        head, b64 = s.split(";base64,", 1)
        return head.split(":", 1)[1], base64.b64decode(b64)
    return None


def public_post_thumb_url(thumb_val: str) -> str:
    s = (thumb_val or "").strip()
    if s.startswith("file:"):
        return "/api/post-thumbs/" + Path(s[5:]).name
    return s


def _save_thumbnail_to_library(title: str, thumbnail_data: str, first_acc: int):
    parsed = read_post_thumb_bytes(thumbnail_data)
    if not parsed:
        return
    try:
        import hashlib
        import re as _re
        import uuid
        from app.api.routes.media import save_media_from_tmp
        from app.core.config import MEDIA

        ctype, raw_bytes = parsed
        ext = ".png" if "png" in ctype else ".webp" if "webp" in ctype else ".jpg"
        thumb_key = "thumb:" + hashlib.sha256(raw_bytes).hexdigest()[:32]
        with db() as c:
            if c.execute("SELECT 1 FROM media WHERE source_url=?", (thumb_key,)).fetchone():
                return
            comp_row = (
                c.execute("SELECT company FROM accounts WHERE id=?", (first_acc,)).fetchone()
                if first_acc
                else None
            )
            comp_id = comp_row["company"] if comp_row else 0
        tid = uuid.uuid4().hex
        tmp = MEDIA / (tid + ".thumb.tmp")
        tmp.write_bytes(raw_bytes)
        try:
            safe_t = (_re.sub(r"[^a-zA-Z0-9._-]+", "_", title.strip()).strip("_") or "thumbnail")[:70] + "_thumb" + ext
            save_media_from_tmp(
                tmp,
                tid,
                safe_t,
                False,
                comp_id,
                first_acc,
                f"{title.strip()[:120]} (Thumbnail)",
                "image",
            )
            with db(True) as c:
                c.execute("UPDATE media SET source_url=? WHERE id=?", (thumb_key, tid))
        finally:
            tmp.unlink(missing_ok=True)
    except Exception:
        pass


def backfill_post_thumbnails():
    with db() as c:
        rows = c.execute(
            """SELECT p.id, p.title, p.thumbnail,
                      COALESCE((SELECT d.account FROM deliveries d WHERE d.post=p.id ORDER BY d.id LIMIT 1), 0) AS acc
               FROM posts p
               WHERE p.thumbnail LIKE 'data:image/%;base64,%'"""
        ).fetchall()
    migrated = False
    for r in rows:
        _save_thumbnail_to_library(r["title"] or "Thumbnail", r["thumbnail"], r["acc"])
        file_ref = store_post_thumb_value(r["thumbnail"])
        if file_ref.startswith("file:"):
            with db(True) as c:
                c.execute("UPDATE posts SET thumbnail=? WHERE id=?", (file_ref, r["id"]))
            migrated = True
    if migrated:
        cache_bump("posts:v")
        async_sync_mongo()


class Move(BaseModel):
    due: int = Field(gt=0, lt=32503680000)
    revision: int


@router.put("/posts/{i}/move")
def move(i: int, b: Move, u=Depends(editor)):
    with db(True) as c:
        editable(c, i, b.revision)
        scheduled = c.execute(
            "SELECT 1 FROM deliveries WHERE post=? AND status='scheduled'", (i,)
        ).fetchone()
        require(not scheduled or b.due > now(), "Choose a future date and time.")
        c.execute("UPDATE posts SET due=?,revision=revision+1 WHERE id=?", (b.due, i))
    cache_bump("posts:v")
    return {"due": b.due}


@router.post("/posts")
def create(b: Post, u=Depends(editor)):
    res = save(b, u)
    cache_bump("posts:v")
    async_sync_mongo()
    return res


@router.put("/posts/{i}")
def update(i: int, b: Post, u=Depends(editor)):
    res = save(b, u, i)
    cache_bump("posts:v")
    async_sync_mongo()
    return res


def _delete_remote_delivery(client, r):
    from urllib.parse import quote
    from app.core.config import LI_VERSION
    from app.social.oauth import bearer
    from app.social.publish import GRAPH

    net = r["network"]
    remote = str(r["remote"] or "").strip()
    if not remote:
        return {"network": net, "status": "local_only"}
    try:
        tok = bearer(client, dict(r))
    except Exception as exc:
        return {"network": net, "status": "error", "detail": str(exc)}

    if net == "youtube":
        yt_id = remote
        if remote.startswith("http"):
            import re
            m_yt = re.search(r"(?:v=|/shorts/|youtu\.be/)([A-Za-z0-9_-]{11})", remote)
            yt_id = m_yt.group(1) if m_yt else ""
        if not yt_id:
            return {"network": net, "status": "skipped", "detail": "Invalid YouTube ID"}
        res = client.delete(
            "https://www.googleapis.com/youtube/v3/videos",
            params={"id": yt_id},
            headers={"Authorization": "Bearer " + tok},
        )
        return {"network": net, "status": "deleted" if res.status_code in (200, 204) else "error", "code": res.status_code}

    if net == "facebook":
        fb_id = _extract_fb_id(remote)
        if not fb_id:
            return {"network": net, "status": "skipped", "detail": "Invalid Facebook ID"}
        ext_id = str(r["external"] or "").strip() if "external" in r.keys() else ""
        updated_ts = int(r["updated"] or 0) if "updated" in r.keys() else 0
        caption = str(r["caption"] or "") if "caption" in r.keys() else ""
        candidates = [f"{ext_id}_{fb_id}", fb_id] if (ext_id and "_" not in fb_id) else [fb_id]
        for cid in candidates:
            res = client.delete(
                f"{GRAPH}/{cid}",
                headers={"Authorization": "Bearer " + tok},
            )
            if res.status_code in (200, 204):
                return {"network": net, "status": "deleted"}
        # Fallback for Reels: resolve video_id from /{ext_id}/video_reels and delete
        if ext_id:
            try:
                vr = client.get(
                    f"{GRAPH}/{ext_id}/video_reels",
                    params={"fields": "id,permalink_url,created_time,description", "limit": 50},
                    headers={"Authorization": "Bearer " + tok},
                )
                if vr.status_code == 200:
                    matched = _match_fb_reel(vr.json().get("data") or [], fb_id, updated_ts, caption)
                    if matched and matched.get("id"):
                        res2 = client.delete(
                            f"{GRAPH}/{matched['id']}",
                            headers={"Authorization": "Bearer " + tok},
                        )
                        if res2.status_code in (200, 204):
                            return {"network": net, "status": "deleted"}
            except Exception:
                pass
        return {"network": net, "status": "error", "detail": "Facebook rejected delete"}

    if net == "linkedin":
        li_urn = remote
        if remote.startswith("http"):
            import re
            m_li = re.search(r"(urn:li:[^/?#]+)", remote)
            li_urn = m_li.group(1) if m_li else ""
        if not li_urn:
            return {"network": net, "status": "skipped", "detail": "Invalid LinkedIn URN"}
        li_headers = {
            "Authorization": "Bearer " + tok,
            "LinkedIn-Version": LI_VERSION,
            "X-Restli-Protocol-Version": "2.0.0",
        }
        edge = "ugcPosts" if "ugcPost" in li_urn else "posts"
        res = client.delete(
            f"https://api.linkedin.com/rest/{edge}/{quote(li_urn, safe='')}",
            headers=li_headers,
        )
        return {"network": net, "status": "deleted" if res.status_code in (200, 204) else "error", "code": res.status_code}

    if net == "x":
        th_id = remote
        if remote.startswith("http"):
            import re
            m_th = re.search(r"/post/([^/?#]+)", remote)
            shortcode = m_th.group(1) if m_th else ""
            th_id = ""
            if shortcode:
                tlist = client.get(
                    "https://graph.threads.net/v1.0/me/threads",
                    params={"fields": "id,permalink", "limit": 50},
                    headers={"Authorization": "Bearer " + tok},
                )
                if tlist.status_code == 200:
                    for item in tlist.json().get("data") or []:
                        if shortcode in str(item.get("permalink") or ""):
                            th_id = str(item.get("id") or "")
                            break
        if not th_id:
            return {"network": net, "status": "skipped", "detail": "Threads ID not found"}
        res = client.delete(
            f"https://graph.threads.net/v1.0/{th_id}",
            headers={"Authorization": "Bearer " + tok},
        )
        return {"network": net, "status": "deleted" if res.status_code in (200, 204) else "error", "code": res.status_code}

    if net == "instagram":
        return {"network": net, "status": "unsupported", "detail": "Instagram API does not allow deleting published posts"}

    return {"network": net, "status": "skipped"}


@router.delete("/posts/{i}")
def delete(
    i: int,
    revision: int,
    delivery_id: int | None = None,
    remote_delete: bool = True,
    u=Depends(editor),
):
    with db() as c:
        post_row = c.execute("SELECT id, revision FROM posts WHERE id=?", (i,)).fetchone()
        if not post_row:
            raise HTTPException(404, "Post not found")
        if int(post_row["revision"]) != revision:
            raise HTTPException(409, "Post was modified. Refresh and try again.")

        if delivery_id is not None:
            deliv_rows = c.execute(
                """SELECT d.id, d.remote, d.updated, p.caption, a.id AS account_id, a.network, a.token, a.expires, a.external
                   FROM deliveries d
                   JOIN posts p ON p.id=d.post
                   JOIN accounts a ON a.id=d.account
                   WHERE d.post=? AND d.id=?""",
                (i, delivery_id),
            ).fetchall()
        else:
            deliv_rows = c.execute(
                """SELECT d.id, d.remote, d.updated, p.caption, a.id AS account_id, a.network, a.token, a.expires, a.external
                   FROM deliveries d
                   JOIN posts p ON p.id=d.post
                   JOIN accounts a ON a.id=d.account
                   WHERE d.post=?""",
                (i,),
            ).fetchall()

    remote_results = []
    if remote_delete and any(str(r["remote"] or "").strip() for r in deliv_rows):
        import httpx
        with httpx.Client(timeout=10) as client:
            for r in deliv_rows:
                if str(r["remote"] or "").strip():
                    remote_results.append(_delete_remote_delivery(client, r))

    with db(True) as c:
        if delivery_id is not None:
            c.execute("DELETE FROM deliveries WHERE id=? AND post=?", (delivery_id, i))
            rem = c.execute("SELECT COUNT(*) FROM deliveries WHERE post=?", (i,)).fetchone()[0]
            if rem == 0:
                c.execute("DELETE FROM posts WHERE id=?", (i,))
            else:
                c.execute("UPDATE posts SET revision=revision+1 WHERE id=?", (i,))
        else:
            c.execute("DELETE FROM posts WHERE id=?", (i,))
    cache_bump("posts:v")
    async_sync_mongo()
    return {"deleted": True, "remote_results": remote_results}


@router.post("/deliveries/{i}/retry")
def retry(i: int, u=Depends(editor)):
    with db(True) as c:
        row = c.execute(
            """SELECT p.*,a.*,p.id pid,a.id aid FROM deliveries d JOIN posts p ON p.id=d.post JOIN accounts a ON a.id=d.account
         WHERE d.id=? AND d.status IN ('failed','review')""",
            (i,),
        ).fetchone()
        if (
            not row
            or not row["enabled"]
            or bool(row["sandbox"]) == LIVE
            or not (row["sandbox"] or row["token"])
        ):
            raise HTTPException(409, "Check delivery state and reconnect the account.")
        c.execute(
            "UPDATE deliveries SET status='scheduled',error='',updated=? WHERE id=?",
            (now(), i),
        )
    cache_bump("posts:v")


@router.get("/deliveries/{i}/story-insights")
def story_insights(i: int, u=Depends(reader)):
    import re
    import httpx
    from app.core.config import GRAPH
    from app.social.oauth import bearer

    with db() as c:
        row = c.execute(
            """SELECT d.*, p.kind, a.network, a.external, a.token, a.sandbox
               FROM deliveries d
               JOIN posts p ON p.id=d.post
               JOIN accounts a ON a.id=d.account
               WHERE d.id=?""",
            (i,),
        ).fetchone()
    if not row:
        raise HTTPException(404, "Delivery not found")
    if row["kind"] != "story":
        raise HTTPException(422, "Story insights are only available for stories.")
    remote = str(row["remote"] or "").strip()
    if not remote or row["sandbox"]:
        return {"available": False, "note": "No live story ID available yet."}

    net = row["network"]
    metrics_out: dict[str, int] = {}
    note = ""
    try:
        with httpx.Client(timeout=httpx.Timeout(12, connect=5)) as client:
            tok = bearer(client, dict(row))
            if net == "instagram":
                ig_graph = GRAPH.replace("graph.facebook.com", "graph.instagram.com") if tok.startswith("IG") else GRAPH
                story_id = ""
                m_id = re.search(r"/stories/[^/]+/(\d+)", remote)
                if m_id:
                    story_id = m_id.group(1)
                elif remote.isdigit():
                    story_id = remote
                else:
                    # Try matching permalink in active stories
                    try:
                        st_res = client.get(
                            f"{ig_graph}/{row['external']}/stories",
                            params={"fields": "id,permalink"},
                            headers={"Authorization": "Bearer " + tok},
                        )
                        if st_res.status_code == 200:
                            for st in st_res.json().get("data") or []:
                                if st.get("permalink") == remote:
                                    story_id = str(st.get("id") or "")
                                    break
                    except Exception:
                        pass
                if not story_id:
                    return {"available": False, "note": "Story ID not found or story has expired (24h limit)."}
                for metric_list in ("views,reach,replies,exits,follows", "reach,impressions,replies,exits"):
                    ins = client.get(
                        f"{ig_graph}/{story_id}/insights",
                        params={"metric": metric_list},
                        headers={"Authorization": "Bearer " + tok},
                    )
                    if ins.status_code == 200:
                        for item in ins.json().get("data") or []:
                            vals = item.get("values") or []
                            val = int(vals[0].get("value", 0)) if vals and isinstance(vals[0].get("value"), (int, float)) else 0
                            metrics_out[item.get("name", "")] = val
                        return {"available": True, "metrics": metrics_out}
                    err_msg = ""
                    try:
                        err_msg = (ins.json().get("error") or {}).get("message") or ""
                    except Exception:
                        pass
                    if err_msg:
                        note = err_msg
                return {"available": False, "note": note or "Story insights unavailable (requires >= 5 viewers and within 24h)."}
            elif net == "facebook":
                return {
                    "available": False,
                    "note": "Facebook Page Stories are ephemeral (24h); use View Story to inspect on Facebook.",
                }
    except Exception as exc:
        return {"available": False, "note": str(exc)}
    return {"available": False, "note": "Insights not supported for this network."}


@router.post("/ai/captions")
def generate_ai_captions(b: dict, u=Depends(reader)):
    from app.social.ai_captions import generate_platform_captions

    result = generate_platform_captions(b)
    return {"title": result.get("title", ""), "captions": result.get("captions", {})}


def signed_post_thumbnail(post_id: int) -> str:
    import jwt
    from app.core.config import SECRET, SITE

    ticket = jwt.encode(
        {"post_thumb": post_id, "exp": now() + 7200},
        SECRET,
        algorithm="HS256",
    )
    return f"{SITE}/api/posts/{post_id}/thumbnail.jpg?ticket={ticket}"


@router.api_route("/post-thumbs/{filename}", methods=["GET", "HEAD"])
def post_thumb_file(filename: str):
    from fastapi.responses import FileResponse

    safe = Path(filename).name
    p = _thumb_dir() / safe
    if not p.is_file():
        raise HTTPException(404, "Thumbnail missing")
    ext = p.suffix.lower()
    ctype = "image/png" if ext == ".png" else "image/webp" if ext == ".webp" else "image/jpeg"
    return FileResponse(p, media_type=ctype)


@router.api_route("/posts/{i}/thumbnail", methods=["GET", "HEAD"])
@router.api_route("/posts/{i}/thumbnail.jpg", methods=["GET", "HEAD"])
def post_thumbnail(i: int, ticket: str):
    import jwt
    from app.core.config import SECRET

    try:
        if jwt.decode(ticket, SECRET, algorithms=["HS256"])["post_thumb"] != i:
            raise ValueError
    except (jwt.PyJWTError, KeyError, ValueError):
        raise HTTPException(403, "Link expired")
    rows = q("SELECT thumbnail FROM posts WHERE id=?", i)[0]
    parsed = read_post_thumb_bytes((rows[0]["thumbnail"] if rows else "") or "")
    if not parsed:
        raise HTTPException(404, "Thumbnail missing")
    ctype, raw_bytes = parsed
    return Response(content=raw_bytes, media_type=ctype)


def _extract_fb_id(remote: str) -> str:
    s = (remote or "").strip()
    if not s:
        return ""
    if not s.startswith("http"):
        return s
    import re
    for pat in (r"/reel/(\d+)", r"/videos/(\d+)", r"story_fbid=(\d+)", r"fbid=(\d+)", r"/posts/([^/?#]+)"):
        m = re.search(pat, s)
        if m:
            return m.group(1)
    return ""


def _parse_iso_ts(val: str) -> int:
    if not val:
        return 0
    try:
        from datetime import datetime
        s = val.strip()
        if s.endswith("+0000") or s.endswith("-0000"):
            s = s[:-5] + "+00:00"
        return int(datetime.fromisoformat(s).timestamp())
    except Exception:
        return 0


def _match_fb_reel(reels: list, fb_id: str, updated_ts: int, caption: str):
    if not reels:
        return None
    for item in reels:
        iid = str(item.get("id") or "")
        iperma = str(item.get("permalink_url") or "")
        if fb_id and (iid == fb_id or fb_id in iperma):
            return item
    best = None
    best_diff = 181
    cap = (caption or "").strip()
    for item in reels:
        ct = _parse_iso_ts(str(item.get("created_time") or ""))
        if updated_ts and ct:
            diff = abs(ct - updated_ts)
            if diff < best_diff:
                best_diff = diff
                best = item
        elif cap and (item.get("description") or "").strip() == cap:
            return item
    return best


def _fetch_post_stats_rows(client, rows, fb_reels_cache=None):
    from urllib.parse import quote
    from app.core.config import LI_VERSION
    from app.social.oauth import bearer
    from app.social.publish import GRAPH

    totals = {"views": 0, "reach": 0, "saves": 0, "likes": 0, "comments": 0, "shares": 0}
    for r in rows:
        net = r["network"]
        remote = str(r["remote"] or "").strip()
        if not remote:
            continue
        try:
            tok = bearer(client, dict(r))
        except Exception:
            continue

        if net == "youtube":
            yt_id = remote
            if remote.startswith("http"):
                import re
                m_yt = re.search(r"(?:v=|/shorts/|youtu\.be/)([A-Za-z0-9_-]{11})", remote)
                yt_id = m_yt.group(1) if m_yt else ""
            if not yt_id:
                continue
            try:
                res = client.get(
                    "https://www.googleapis.com/youtube/v3/videos",
                    params={"part": "statistics", "id": yt_id},
                    headers={"Authorization": "Bearer " + tok},
                )
                if res.status_code == 200:
                    items = res.json().get("items") or []
                    if items:
                        st = items[0].get("statistics") or {}
                        totals["views"] += int(st.get("viewCount", 0))
                        totals["likes"] += int(st.get("likeCount", 0))
                        totals["comments"] += int(st.get("commentCount", 0))
                        totals["saves"] += int(st.get("favoriteCount", 0))
            except Exception:
                pass

        elif net == "facebook":
            fb_id = _extract_fb_id(remote)
            if not fb_id:
                continue
            r_keys = r.keys() if hasattr(r, "keys") else r.keys()
            ext_id = str(r["external"] or "").strip() if "external" in r_keys else ""
            updated_ts = int(r["updated"] or 0) if "updated" in r_keys else 0
            caption = str(r["caption"] or "") if "caption" in r_keys else ""

            # 1. Check cached or live Page video_reels (returns views, likes, comments without needing pages_read_engagement)
            reels_list = None
            if ext_id:
                if fb_reels_cache is not None and ext_id in fb_reels_cache:
                    reels_list = fb_reels_cache[ext_id]
                else:
                    try:
                        vr = client.get(
                            f"{GRAPH}/{ext_id}/video_reels",
                            params={
                                "fields": "id,permalink_url,views,created_time,description,likes.summary(true),comments.summary(true)",
                                "limit": 50,
                            },
                            headers={"Authorization": "Bearer " + tok},
                        )
                        if vr.status_code == 200:
                            reels_list = vr.json().get("data") or []
                            if fb_reels_cache is not None:
                                fb_reels_cache[ext_id] = reels_list
                    except Exception:
                        pass

            matched_reel = _match_fb_reel(reels_list or [], fb_id, updated_ts, caption)
            if matched_reel:
                totals["views"] += int(matched_reel.get("views", 0) or 0)
                totals["likes"] += int(((matched_reel.get("likes") or {}).get("summary") or {}).get("total_count", 0))
                totals["comments"] += int(((matched_reel.get("comments") or {}).get("summary") or {}).get("total_count", 0))
                continue

            # 2. Fallback for non-reel Page posts (requires pages_read_engagement)
            candidates = [f"{ext_id}_{fb_id}", fb_id] if (ext_id and "_" not in fb_id) else [fb_id]
            matched_fb_obj = ""
            skip_insights = False
            for cid in candidates:
                try:
                    res = client.get(
                        f"{GRAPH}/{cid}",
                        params={"fields": "likes.summary(true),comments.summary(true),shares"},
                        headers={"Authorization": "Bearer " + tok},
                    )
                    if res.status_code == 200:
                        data = res.json() or {}
                        totals["likes"] += int(((data.get("likes") or {}).get("summary") or {}).get("total_count", 0))
                        totals["comments"] += int(((data.get("comments") or {}).get("summary") or {}).get("total_count", 0))
                        totals["shares"] += int((data.get("shares") or {}).get("count", 0))
                        matched_fb_obj = cid
                        break
                    else:
                        err_code = ((res.json() or {}).get("error") or {}).get("code")
                        if err_code in (10, 12, 190):
                            skip_insights = True
                            break
                except Exception:
                    pass
            if not skip_insights and matched_fb_obj:
                for metrics in ("post_impressions_unique,post_impressions", "total_video_views", "blue_reels_play_count"):
                    try:
                        ins = client.get(
                            f"{GRAPH}/{matched_fb_obj}/insights",
                            params={"metric": metrics},
                            headers={"Authorization": "Bearer " + tok},
                        )
                        if ins.status_code == 200:
                            for item in ins.json().get("data") or []:
                                name = item.get("name")
                                vals = item.get("values") or []
                                val = int(vals[0].get("value", 0)) if vals and isinstance(vals[0].get("value"), (int, float)) else 0
                                if name == "post_impressions_unique":
                                    totals["reach"] += val
                                elif name in ("total_video_views", "blue_reels_play_count"):
                                    totals["views"] = max(totals["views"], val)
                                elif name == "post_impressions" and totals["views"] == 0:
                                    totals["views"] += val
                        else:
                            err_code = ((ins.json() or {}).get("error") or {}).get("code")
                            if err_code in (10, 12, 190):
                                break
                    except Exception:
                        pass

        elif net == "instagram":
            ig_graph = (
                GRAPH.replace("graph.facebook.com", "graph.instagram.com")
                if tok.startswith("IG")
                else GRAPH
            )
            ig_id = ""
            is_story_post = "/stories/" in remote or (str(r["kind"] or "") == "story" if "kind" in r.keys() else False)
            ext_id = str(r["external"] or "").strip() if "external" in r.keys() else ""
            if remote.startswith("http"):
                import re
                m_st = re.search(r"/stories/[^/]+/(\d+)", remote)
                if m_st:
                    if ext_id:
                        try:
                            st_res = client.get(
                                f"{ig_graph}/{ext_id}/stories",
                                params={"fields": "id,permalink", "limit": 50},
                                headers={"Authorization": "Bearer " + tok},
                            )
                            if st_res.status_code == 200:
                                for st in st_res.json().get("data") or []:
                                    st_perm = str(st.get("permalink") or "").rstrip("/")
                                    st_tail = st_perm.split("?")[0].rstrip("/").split("/")[-1]
                                    if str(st.get("id") or "") == m_st.group(1) or st_tail == m_st.group(1):
                                        ig_id = str(st.get("id") or "")
                                        break
                        except Exception:
                            pass
                    if not ig_id:
                        ig_id = m_st.group(1)
                else:
                    m_sc = re.search(r"/(?:p|reel|tv)/([^/?#]+)", remote)
                    shortcode = m_sc.group(1) if m_sc else ""
                    if shortcode and ext_id:
                        try:
                            mlist = client.get(
                                f"{ig_graph}/{ext_id}/media",
                                params={"fields": "id,permalink", "limit": 50},
                                headers={"Authorization": "Bearer " + tok},
                            )
                            if mlist.status_code == 200:
                                for item in mlist.json().get("data") or []:
                                    if shortcode in str(item.get("permalink") or ""):
                                        ig_id = str(item.get("id") or "")
                                        break
                        except Exception:
                            pass
            else:
                ig_id = remote
            if not ig_id:
                continue
            if not is_story_post:
                try:
                    res = client.get(
                        f"{ig_graph}/{ig_id}",
                        params={"fields": "like_count,comments_count"},
                        headers={"Authorization": "Bearer " + tok},
                    )
                    if res.status_code == 200:
                        data = res.json() or {}
                        totals["likes"] += int(data.get("like_count", 0))
                        totals["comments"] += int(data.get("comments_count", 0))
                except Exception:
                    pass
            metric_candidates = (
                ("views,reach,replies", "views,reach", "reach,impressions,replies", "reach,impressions")
                if is_story_post
                else ("reach,saved,shares,views", "reach,saved,plays,shares", "impressions,reach,saved")
            )
            for metrics in metric_candidates:
                try:
                    ins = client.get(
                        f"{ig_graph}/{ig_id}/insights",
                        params={"metric": metrics},
                        headers={"Authorization": "Bearer " + tok},
                    )
                    if ins.status_code == 200:
                        for item in ins.json().get("data") or []:
                            name = item.get("name")
                            vals = item.get("values") or []
                            val = int(vals[0].get("value", 0)) if vals and isinstance(vals[0].get("value"), (int, float)) else 0
                            if name == "reach":
                                totals["reach"] = max(totals["reach"], val)
                            elif name == "saved":
                                totals["saves"] = max(totals["saves"], val)
                            elif name == "shares":
                                totals["shares"] = max(totals["shares"], val)
                            elif name == "replies":
                                totals["comments"] = max(totals["comments"], val)
                            elif name in ("views", "plays", "impressions"):
                                totals["views"] = max(totals["views"], val)
                        break
                except Exception:
                    pass

        elif net == "pinterest":
            import re
            from datetime import datetime, timedelta

            pin_id = ""
            if remote.startswith("http"):
                m_pin = re.search(r"/pin/([^/?#]+)", remote)
                pin_id = m_pin.group(1) if m_pin else ""
            else:
                pin_id = remote
            if not pin_id:
                continue
            try:
                end_dt = datetime.utcnow().strftime("%Y-%m-%d")
                start_dt = (datetime.utcnow() - timedelta(days=30)).strftime("%Y-%m-%d")
                pins = client.get(
                    f"https://api.pinterest.com/v5/pins/{pin_id}/analytics",
                    params={
                        "start_date": start_dt,
                        "end_date": end_dt,
                        "metric_types": "IMPRESSION,PIN_CLICK,SAVE",
                    },
                    headers={"Authorization": "Bearer " + tok},
                )
                if pins.status_code == 200:
                    all_m = ((pins.json().get("all") or {}).get("summary_metrics") or {})
                    totals["views"] += int(all_m.get("IMPRESSION", 0) or 0)
                    totals["saves"] += int(all_m.get("SAVE", 0) or 0)
                    totals["shares"] += int(all_m.get("PIN_CLICK", 0) or 0)
            except Exception:
                pass

        elif net == "x":
            th_id = ""
            if remote.startswith("http"):
                import re
                m_th = re.search(r"/post/([^/?#]+)", remote)
                shortcode = m_th.group(1) if m_th else ""
                if shortcode:
                    try:
                        tlist = client.get(
                            "https://graph.threads.net/v1.0/me/threads",
                            params={"fields": "id,permalink", "limit": 50},
                            headers={"Authorization": "Bearer " + tok},
                        )
                        if tlist.status_code == 200:
                            for item in tlist.json().get("data") or []:
                                if shortcode in str(item.get("permalink") or ""):
                                    th_id = str(item.get("id") or "")
                                    break
                    except Exception:
                        pass
            else:
                th_id = remote
            if not th_id:
                continue
            try:
                ins = client.get(
                    f"https://graph.threads.net/v1.0/{th_id}/insights",
                    params={"metric": "views,likes,replies,reposts,quotes"},
                    headers={"Authorization": "Bearer " + tok},
                )
                if ins.status_code == 200:
                    for item in ins.json().get("data") or []:
                        name = item.get("name")
                        vals = item.get("values") or []
                        tv = (item.get("total_value") or {}).get("value")
                        if vals and isinstance(vals[0].get("value"), (int, float)):
                            val = int(vals[0]["value"])
                        elif isinstance(tv, (int, float)):
                            val = int(tv)
                        else:
                            val = 0
                        if name == "views":
                            totals["views"] += val
                        elif name == "likes":
                            totals["likes"] += val
                        elif name == "replies":
                            totals["comments"] += val
                        elif name in ("reposts", "quotes"):
                            totals["shares"] += val
            except Exception:
                pass

        elif net == "linkedin":
            li_urn = remote
            if remote.startswith("http"):
                import re
                m_li = re.search(r"(urn:li:[^/?#]+)", remote)
                li_urn = m_li.group(1) if m_li else ""
            if not li_urn:
                continue
            li_headers = {
                "Authorization": "Bearer " + tok,
                "LinkedIn-Version": LI_VERSION,
                "X-Restli-Protocol-Version": "2.0.0",
            }
            try:
                res = client.get(
                    f"https://api.linkedin.com/rest/socialActions/{quote(li_urn, safe='')}",
                    headers=li_headers,
                )
                if res.status_code == 200:
                    data = res.json() or {}
                    totals["likes"] += int((data.get("likesSummary") or {}).get("totalLikes", 0))
                    totals["comments"] += int((data.get("commentsSummary") or {}).get("totalFirstLevelComments", 0))
            except Exception:
                pass
            ext_id = str(r["external"] or "").strip() if "external" in r.keys() else ""
            if ext_id.startswith("urn:li:organization:"):
                try:
                    param_key = "ugcPosts[0]" if "ugcPost" in li_urn else "shares[0]"
                    st_res = client.get(
                        "https://api.linkedin.com/rest/organizationalEntityShareStatistics",
                        params={"q": "organizationalEntity", "organizationalEntity": ext_id, param_key: li_urn},
                        headers=li_headers,
                    )
                    if st_res.status_code == 200:
                        elems = st_res.json().get("elements") or []
                        if elems:
                            tstats = elems[0].get("totalShareStatistics") or {}
                            totals["views"] += int(tstats.get("impressionCount", 0))
                            totals["reach"] += int(tstats.get("uniqueImpressionsCount", 0))
                            totals["shares"] += int(tstats.get("shareCount", 0))
                            if totals["likes"] == 0:
                                totals["likes"] += int(tstats.get("likeCount", 0))
                            if totals["comments"] == 0:
                                totals["comments"] += int(tstats.get("commentCount", 0))
                except Exception:
                    pass

    return totals


@router.get("/posts/{i}/stats")
def post_stats(i: int, u=Depends(reader)):
    with db() as c:
        rows = c.execute(
            """SELECT d.remote, d.updated, p.caption, a.id, a.name AS account_name, a.network, a.token, a.expires, a.external
               FROM deliveries d
               JOIN posts p ON p.id = d.post
               JOIN accounts a ON a.id = d.account
               WHERE d.post=? AND d.remote<>''""",
            (i,),
        ).fetchall()
    import httpx

    totals = {"views": 0, "reach": 0, "saves": 0, "likes": 0, "comments": 0, "shares": 0}
    accounts = []
    with httpx.Client(timeout=10) as client:
        for r in rows:
            per = _fetch_post_stats_rows(client, [r])
            for k in totals:
                totals[k] += per.get(k, 0)
            accounts.append({
                "account_id": r["id"],
                "account_name": r["account_name"],
                "network": r["network"],
                "remote": r["remote"],
                **per,
            })
    return {**totals, "accounts": accounts}


@router.post("/posts/stats/batch")
def post_stats_batch(b: dict, u=Depends(reader)):
    raw_ids = b.get("post_ids") or []
    post_ids = [int(x) for x in raw_ids if str(x).isdigit()][:40]
    if not post_ids:
        return {"stats": {}}
    placeholders = ",".join("?" for _ in post_ids)
    with db() as c:
        rows = c.execute(
            f"""SELECT d.post, d.remote, d.updated, p.caption, a.id, a.network, a.token, a.expires, a.external
                FROM deliveries d
                JOIN posts p ON p.id = d.post
                JOIN accounts a ON a.id = d.account
                WHERE d.post IN ({placeholders}) AND d.remote<>''""",
            tuple(post_ids),
        ).fetchall()

    by_post: dict[int, list] = {pid: [] for pid in post_ids}
    yt_by_account: dict[int, list[tuple[int, str, dict]]] = {}
    fb_accounts: dict[str, dict] = {}
    other_by_post: dict[int, list] = {}
    for r in rows:
        pid = int(r["post"])
        by_post.setdefault(pid, []).append(r)
        if r["network"] == "youtube":
            yt_by_account.setdefault(int(r["id"]), []).append((pid, str(r["remote"]), dict(r)))
        else:
            if r["network"] == "facebook" and r["external"]:
                fb_accounts.setdefault(str(r["external"]), dict(r))
            other_by_post.setdefault(pid, []).append(r)

    from concurrent.futures import ThreadPoolExecutor
    import httpx
    from app.social.oauth import bearer
    from app.social.publish import GRAPH

    out: dict[str, dict[str, int]] = {
        str(pid): {"views": 0, "reach": 0, "saves": 0, "likes": 0, "comments": 0, "shares": 0}
        for pid, prows in by_post.items()
        if prows
    }

    # 1. Batch YouTube stats per account (up to 50 videos in one request)
    with httpx.Client(timeout=5) as yt_client:
        for _, items in yt_by_account.items():
            try:
                tok = bearer(yt_client, items[0][2])
                vid_to_pids: dict[str, list[int]] = {}
                for pid, vid, _ in items:
                    vid_to_pids.setdefault(vid, []).append(pid)
                ids_param = ",".join(vid_to_pids.keys())
                res = yt_client.get(
                    "https://www.googleapis.com/youtube/v3/videos",
                    params={"part": "statistics", "id": ids_param},
                    headers={"Authorization": "Bearer " + tok},
                )
                if res.status_code == 200:
                    for v in res.json().get("items") or []:
                        vid = v.get("id")
                        st = v.get("statistics") or {}
                        for pid in vid_to_pids.get(vid, []):
                            entry = out[str(pid)]
                            entry["views"] += int(st.get("viewCount", 0))
                            entry["likes"] += int(st.get("likeCount", 0))
                            entry["comments"] += int(st.get("commentCount", 0))
                            entry["saves"] += int(st.get("favoriteCount", 0))
            except Exception:
                pass

    # 2. Pre-fetch Facebook Page video_reels once per Page
    fb_reels_cache: dict[str, list] = {}
    if fb_accounts:
        with httpx.Client(timeout=5) as fb_client:
            for ext_id, acc_dict in fb_accounts.items():
                try:
                    tok = bearer(fb_client, acc_dict)
                    vr = fb_client.get(
                        f"{GRAPH}/{ext_id}/video_reels",
                        params={
                            "fields": "id,permalink_url,views,created_time,description,likes.summary(true),comments.summary(true)",
                            "limit": 50,
                        },
                        headers={"Authorization": "Bearer " + tok},
                    )
                    fb_reels_cache[ext_id] = vr.json().get("data") or [] if vr.status_code == 200 else []
                except Exception:
                    fb_reels_cache[ext_id] = []

    # 3. Fetch non-YouTube stats concurrently using cached FB reels
    def _fetch_one(item):
        pid, prows = item
        with httpx.Client(timeout=4) as cl:
            return pid, _fetch_post_stats_rows(cl, prows, fb_reels_cache=fb_reels_cache)

    if other_by_post:
        with ThreadPoolExecutor(max_workers=8) as pool:
            for pid, res_stats in pool.map(_fetch_one, other_by_post.items()):
                entry = out[str(pid)]
                for k in entry:
                    entry[k] += res_stats.get(k, 0)

    return {"stats": out}


@router.post("/posts/{i}/resolve-urls")
def resolve_post_urls(i: int, u=Depends(reader)):
    import httpx
    from app.social.oauth import bearer
    from app.social.publish import GRAPH

    with db() as c:
        rows = c.execute(
            """SELECT d.id as delivery_id, d.remote, a.id, a.network, a.token, a.expires
               FROM deliveries d
               JOIN accounts a ON a.id = d.account
               WHERE d.post=? AND d.remote<>''""",
            (i,),
        ).fetchall()

    resolved: dict[int, str] = {}
    updates: list[tuple[int, str]] = []
    with httpx.Client(timeout=10) as client:
        for r in rows:
            remote = str(r["remote"] or "").strip()
            if not remote:
                continue
            if remote.startswith("http://") or remote.startswith("https://"):
                resolved[r["delivery_id"]] = remote
                continue
            if r["network"] == "instagram":
                try:
                    tok = bearer(client, dict(r))
                    ig_graph = (
                        GRAPH.replace("graph.facebook.com", "graph.instagram.com")
                        if tok.startswith("IG")
                        else GRAPH
                    )
                    res = client.get(
                        f"{ig_graph}/{remote}",
                        params={"fields": "permalink"},
                        headers={"Authorization": "Bearer " + tok},
                    )
                    if res.status_code == 200:
                        perma = (res.json() or {}).get("permalink")
                        if perma:
                            resolved[r["delivery_id"]] = perma
                            updates.append((r["delivery_id"], perma))
                except Exception:
                    pass
            elif r["network"] == "x":
                try:
                    tok = bearer(client, dict(r))
                    res = client.get(
                        f"https://graph.threads.net/v1.0/{remote}",
                        params={"fields": "permalink"},
                        headers={"Authorization": "Bearer " + tok},
                    )
                    if res.status_code == 200:
                        perma = (res.json() or {}).get("permalink")
                        if perma:
                            resolved[r["delivery_id"]] = perma
                            updates.append((r["delivery_id"], perma))
                except Exception:
                    pass
            elif r["network"] == "facebook":
                try:
                    tok = bearer(client, dict(r))
                    res = client.get(
                        f"{GRAPH}/{remote}",
                        params={"fields": "permalink_url"},
                        headers={"Authorization": "Bearer " + tok},
                    )
                    if res.status_code == 200:
                        perma = (res.json() or {}).get("permalink_url")
                        if perma:
                            resolved[r["delivery_id"]] = perma
                            updates.append((r["delivery_id"], perma))
                except Exception:
                    pass

    if updates:
        with db() as c:
            for did, url in updates:
                c.execute("UPDATE deliveries SET remote=? WHERE id=?", (url, did))
                c.execute(
                    "UPDATE logs SET remote=?, release_url=? WHERE delivery_id=?",
                    (url, url, did),
                )
        cache_bump("posts:v")
        async_sync_mongo()

    return {"resolved": resolved}


@router.get("/posts")
def posts(
    start: int = 0,
    end: int = 32503680000,
    search: str = Query("", max_length=200),
    network: str = "",
    kind: str = "",
    company: int = 0,
    account: int = 0,
    status: str = "",
    media: str = "",
    order: Literal["recent", "oldest", "name"] = "oldest",
    offset: int = Query(0, ge=0),
    limit: int = Query(200, ge=1, le=500),
    u=Depends(reader),
):
    q_hash = hashlib.sha256(
        json.dumps(
            [start, end, search, network, kind, company, account, status, media, order, offset, limit],
            sort_keys=True,
        ).encode()
    ).hexdigest()[:16]
    cache_key = f"posts:v{cache_version('posts:v')}:{q_hash}"
    cached = cache_get(cache_key)
    if cached is not None:
        return cached
    where = ["p.due>=?", "p.due<?"]
    args = [start, end]
    if media:
        where.append("p.media=?")
        args.append(media)
    if kind:
        where.append("p.kind=?")
        args.append(kind)
    if search.strip():
        clause, params = predicate(search)
        where.append(
            "("
            + clause
            + " OR p.media IN (SELECT media FROM media_info WHERE instr(fold(title),?)))"
        )
        args.extend([*params, search.strip().casefold()])
    match = []
    for col, val in (
        ("a.company", company),
        ("a.id", account),
        ("a.network", network),
        ("d.status", status),
    ):
        if val:
            match.append(col + "=?")
            args.append(val)
    if match:
        clause = (
            "EXISTS (SELECT 1 FROM deliveries d JOIN accounts a ON a.id=d.account WHERE d.post=p.id AND "
            + " AND ".join(match)
            + ")"
        )
        if match == ["d.status=?"] and status == "draft":
            clause = (
                "("
                + clause
                + " OR NOT EXISTS(SELECT 1 FROM deliveries WHERE post=p.id))"
            )
        where.append(clause)
    base = " FROM posts p LEFT JOIN media m ON m.id=p.media LEFT JOIN users u ON u.id=p.owner WHERE " + " AND ".join(
        where
    )
    with db() as c:
        count = c.execute("SELECT count(*)" + base, args).fetchone()[0]
        sorting = {
            "recent": "p.due DESC,p.id DESC",
            "oldest": "p.due,p.id",
            "name": "fold(p.title),p.id",
        }[order]
        rows = c.execute(
            "SELECT p.*,COALESCE(u.name,'Admin') AS author,m.name filename,m.video,m.width,m.height,m.duration,m.size"
            + base
            + " ORDER BY "
            + sorting
            + " LIMIT ? OFFSET ?",
            [*args, limit, offset],
        )
        data = {
            r["id"]: dict(
                r,
                thumbnail=public_post_thumb_url(r["thumbnail"] or ""),
                deliveries=[],
            )
            for r in rows
        }
        story_pairs: set[tuple[str, int]] = set()
        if data:
            media_list = list({r["media"] for r in data.values() if r.get("media")})
            if media_list:
                for sr in c.execute(
                    "SELECT DISTINCT media, due FROM posts WHERE kind='story' AND media IN ("
                    + ",".join("?" * len(media_list))
                    + ")",
                    media_list,
                ):
                    story_pairs.add((sr[0], sr[1]))
            for pid, p_row in data.items():
                if p_row.get("kind") != "story":
                    has_st = (p_row.get("media"), p_row.get("due")) in story_pairs
                    if not has_st:
                        try:
                            has_st = bool(json.loads(p_row.get("settings") or "{}").get("also_story"))
                        except Exception:
                            has_st = False
                    p_row["has_story"] = has_st
            for d in c.execute(
                "SELECT * FROM deliveries WHERE post IN ("
                + ",".join("?" * len(data))
                + ") ORDER BY id",
                list(data),
            ):
                data[d["post"]]["deliveries"].append(dict(d))
        result = dict(total=count, items=list(data.values()))
        cache_set(cache_key, result, ttl=20)
        return result
