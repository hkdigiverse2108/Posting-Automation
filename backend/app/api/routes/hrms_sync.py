import base64
import hashlib
import hmac
import logging
import re
import time
import uuid
from datetime import datetime
from os import getenv
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app.api.deps import editor, reader
from app.api.routes.media import path, save_media_from_tmp, thumb
from app.api.routes.posts import Post as PostSchema, validate as validate_post
from app.core.config import LIVE, MAX_MB, MEDIA
from app.db.cache import cache_bump, cache_del
from app.db.database import db
from app.db.mongo import async_sync_mongo
from app.social import now

router = APIRouter()


def _hrms_config() -> tuple[str, str]:
    base = (getenv("HRMS_API_URL") or "").strip().rstrip("/")
    key = (getenv("HRMS_INTERNAL_API_KEY") or "").strip()
    return base, key


def hrms_signed_headers(method: str, api_path: str, secret: str) -> dict[str, str]:
    """Generate short-lived HMAC-SHA256 headers so the raw secret never travels over HTTP."""
    ts = str(int(time.time()))
    msg = f"{ts}:{method.upper()}:{api_path}".encode("utf-8")
    sig = hmac.new(secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()
    return {"X-HRMS-Timestamp": ts, "X-HRMS-Signature": sig}


def _extract_drive_folder_file_ids(fid: str) -> list[str]:
    for view in ("grid", "list"):
        try:
            with httpx.Client(follow_redirects=True, timeout=10) as hc:
                res = hc.get(
                    f"https://drive.google.com/embeddedfolderview?id={fid}#{view}",
                    headers={"User-Agent": "Mozilla/5.0"},
                )
            if res.status_code >= 400:
                continue
            file_ids = list(
                dict.fromkeys(
                    x
                    for x in re.findall(r"(?:id=|/file/d/)([a-zA-Z0-9_-]{25,45})", res.text)
                    if x != fid
                )
            )
            if file_ids:
                return file_ids[:10]
        except Exception:
            pass
    return []


def expand_media_download_urls(raw_url: str, hrms_base: str) -> list[str]:
    raw = (raw_url or "").strip()
    if not raw or raw.lower() in ("not required", "n/a", "na", "none", "null", "-"):
        return []
    folder_m = re.search(r"drive\.google\.com/drive/(?:u/\d+/)?folders/([a-zA-Z0-9_-]+)", raw)
    if folder_m:
        fid = folder_m.group(1)
        file_ids = _extract_drive_folder_file_ids(fid)
        if file_ids:
            return [
                f"https://drive.usercontent.google.com/download?id={x}&export=download&confirm=t"
                for x in file_ids
            ]
        raise HTTPException(
            422,
            "Could not find a downloadable file inside the Google Drive folder (check sharing is 'Anyone with the link').",
        )
    single = normalize_media_download_url(raw, hrms_base)
    return [single] if single else []


def normalize_media_download_url(raw_url: str, hrms_base: str) -> str:
    raw = (raw_url or "").strip()
    if not raw or raw.lower() in ("not required", "n/a", "na", "none", "null", "-"):
        return ""
    if raw.startswith("/"):
        if not hrms_base:
            raise HTTPException(400, "HRMS_API_URL is required for relative media paths")
        return f"{hrms_base}{raw}"

    # Convert Google Drive folder share links to the first file's direct download URL
    folder_m = re.search(r"drive\.google\.com/drive/(?:u/\d+/)?folders/([a-zA-Z0-9_-]+)", raw)
    if folder_m:
        file_ids = _extract_drive_folder_file_ids(folder_m.group(1))
        if file_ids:
            return f"https://drive.usercontent.google.com/download?id={file_ids[0]}&export=download&confirm=t"
        raise HTTPException(422, "Could not find a downloadable file inside the Google Drive folder (check sharing is 'Anyone with the link').")

    # Convert Google Drive share links to direct download URLs (bypasses virus-scan HTML for large videos)
    m = re.search(r"drive\.google\.com/file/d/([a-zA-Z0-9_-]+)", raw)
    if not m:
        m = re.search(r"drive\.google\.com/(?:open|uc)\?(?:.*&)?id=([a-zA-Z0-9_-]+)", raw)
    if m:
        return f"https://drive.usercontent.google.com/download?id={m.group(1)}&export=download&confirm=t"

    parsed = urlsplit(raw)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        return ""
    return raw


def _find_reusable_media(url: str) -> tuple[str, bool] | None:
    if not url:
        return None
    with db() as c:
        rows = c.execute(
            "SELECT id, video FROM media WHERE source_url=? ORDER BY created DESC LIMIT 5",
            (url,),
        ).fetchall()
    for row in rows:
        m = dict(row)
        if path(m).exists():
            return m["id"], bool(m["video"])
    return None


def download_remote_media(
    raw_url: str,
    hrms_base: str,
    company: int,
    account: int,
    title: str,
    kind: Literal["", "image", "video", "story", "reel"],
) -> tuple[str, bool, bool]:
    url = normalize_media_download_url(raw_url, hrms_base)
    if not url:
        raise HTTPException(422, "Empty media URL")

    existing = _find_reusable_media(url)
    if existing:
        return existing[0], existing[1], True

    i = uuid.uuid4().hex
    tmp = MEDIA / (i + ".tmp")
    try:
        with httpx.Client(follow_redirects=True, timeout=httpx.Timeout(60, connect=10)) as client:
            with client.stream("GET", url, headers={"User-Agent": "PlannerBot/1.0"}) as res:
                if res.status_code >= 400:
                    raise HTTPException(422, f"Failed to download media (HTTP {res.status_code})")
                ctype = (res.headers.get("content-type") or "").lower()
                if "text/html" in ctype:
                    if "drive.google.com" in url or "drive.usercontent.google.com" in url:
                        raise HTTPException(
                            422,
                            "Google Drive link is private or restricted. Set sharing to 'Anyone with the link' in Google Drive.",
                        )
                    raise HTTPException(
                        422,
                        "Media URL returned an HTML page instead of a direct image/video file (check sharing permissions).",
                    )
                total = 0
                with tmp.open("wb") as f:
                    for chunk in res.iter_bytes(chunk_size=1024 * 256):
                        total += len(chunk)
                        if total > MAX_MB * 1024**2:
                            raise HTTPException(413, f"Downloaded media exceeds {MAX_MB} MB limit")
                        f.write(chunk)

        with tmp.open("rb") as raw:
            header = raw.read(16)
        is_video = len(header) >= 8 and header[4:8] == b"ftyp"
        ext = ".mp4" if is_video else ".jpg"
        safe_name = (re.sub(r"[^a-zA-Z0-9._-]+", "_", title).strip("_") or "hrms_media")[:80] + ext
        save_media_from_tmp(tmp, i, safe_name, is_video, company, account, title[:150], kind)
        with db(True) as c:
            c.execute("UPDATE media SET source_url=? WHERE id=?", (url, i))
        return i, is_video, False
    except HTTPException:
        path({"id": i, "video": False}).unlink(missing_ok=True)
        path({"id": i, "video": True}).unlink(missing_ok=True)
        thumb(i).unlink(missing_ok=True)
        raise
    except Exception as exc:
        path({"id": i, "video": False}).unlink(missing_ok=True)
        path({"id": i, "video": True}).unlink(missing_ok=True)
        thumb(i).unlink(missing_ok=True)
        raise HTTPException(422, f"Could not download/process media: {exc}") from exc
    finally:
        tmp.unlink(missing_ok=True)


def _find_reusable_thumbnail(content_id: str) -> str:
    if not content_id:
        return ""
    with db() as c:
        row = c.execute(
            "SELECT thumbnail FROM posts WHERE hrms_content_id=? AND thumbnail!='' ORDER BY id DESC LIMIT 1",
            (content_id,),
        ).fetchone()
    if not row:
        return ""
    from app.api.routes.posts import public_post_thumb_url

    return public_post_thumb_url(row[0])


def download_remote_thumbnail(raw_url: str, hrms_base: str, content_id: str = "") -> str:
    cached = _find_reusable_thumbnail(content_id)
    if cached:
        return cached
    url = normalize_media_download_url(raw_url, hrms_base)
    if not url:
        return ""
    try:
        with httpx.Client(follow_redirects=True, timeout=httpx.Timeout(30, connect=10)) as client:
            res = client.get(url, headers={"User-Agent": "PlannerBot/1.0"})
            if res.status_code >= 400:
                return ""
            ctype = (res.headers.get("content-type") or "").split(";")[0].strip().lower()
            data = res.content
            if not data or len(data) > 5 * 1024 * 1024 or "text/html" in ctype:
                return ""
            if not ctype.startswith("image/"):
                if data[:3] == b"\xff\xd8\xff":
                    ctype = "image/jpeg"
                elif data[:8] == b"\x89PNG\r\n\x1a\n":
                    ctype = "image/png"
                elif data[:4] == b"RIFF" and data[8:12] == b"WEBP":
                    ctype = "image/webp"
                else:
                    return ""
            from app.api.routes.posts import public_post_thumb_url, store_post_thumb_value

            file_ref = store_post_thumb_value(
                f"data:{ctype};base64,{base64.b64encode(data).decode('ascii')}"
            )
            return public_post_thumb_url(file_ref)
    except Exception as exc:
        logging.warning("HRMS thumbnail download skipped: %s", exc)
        return ""


@router.get("/hrms/projects")
def list_hrms_projects(u=Depends(reader)):
    base, key = _hrms_config()
    if not base or not key:
        return {"configured": False, "items": []}
    api_path = "/internal/cc/projects"
    try:
        with httpx.Client(timeout=httpx.Timeout(12, connect=5)) as client:
            res = client.get(
                f"{base}{api_path}",
                headers=hrms_signed_headers("GET", api_path, key),
            )
        if res.status_code >= 400:
            raise HTTPException(502, f"HRMS returned HTTP {res.status_code}")
        payload = res.json()
        return {"configured": True, "items": payload.get("items") or []}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(502, f"Could not reach HRMS API: {exc}") from exc


@router.get("/hrms/cc-items")
def list_hrms_cc_items(
    approval_status: str = "",
    include_published: bool = False,
    project_id: str = "",
    date: str = "",
    search: str = Query("", max_length=200),
    u=Depends(reader),
):
    base, key = _hrms_config()
    if not base or not key:
        return {"configured": False, "items": []}

    params: dict[str, str] = {}
    if approval_status.strip():
        params["approval_status"] = approval_status.strip()
    if include_published:
        params["include_published"] = "true"
    if project_id:
        params["project_id"] = project_id
    if date.strip():
        params["date"] = date.strip()[:10]
    if search.strip():
        params["search"] = search.strip()

    api_path = "/internal/cc/ready-to-post"
    try:
        with httpx.Client(timeout=httpx.Timeout(15, connect=5)) as client:
            res = client.get(
                f"{base}{api_path}",
                params=params,
                headers=hrms_signed_headers("GET", api_path, key),
            )
        if res.status_code >= 400:
            raise HTTPException(502, f"HRMS returned HTTP {res.status_code}")
        payload = res.json()
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(502, f"Could not reach HRMS API: {exc}") from exc

    items = payload.get("items") or []
    with db() as c:
        imported_ids = {
            r[0]
            for r in c.execute(
                "SELECT hrms_content_id FROM posts WHERE hrms_content_id != ''"
            ).fetchall()
        }
    for item in items:
        item["already_imported"] = item.get("id") in imported_ids
    hrms_web_url = (getenv("HRMS_WEB_URL") or "").strip().rstrip("/")
    if not hrms_web_url and base:
        hrms_web_url = base.replace("://api-hrms.", "://hrms.").replace("://api.", "://")
    return {"configured": True, "total": len(items), "hrms_web_url": hrms_web_url, "items": items}


class HrmsImportRequest(BaseModel):
    content_id: str = Field(min_length=1, max_length=120)
    project_name: str = Field(default="HRMS Brand", max_length=80)
    topic_title: str = Field(min_length=1, max_length=100)
    caption_text: str = Field(default="", max_length=63206)
    content_type: str = "Post"
    schedule_date: str = ""
    schedule_time: str = "18:00"
    media_url: str = ""
    thumbnail_url: str = ""
    company_id: int = 0
    accounts: list[int] = Field(default_factory=list, max_length=50)
    action: Literal["schedule", "draft", "now"] = "schedule"


class HrmsPrepareRequest(BaseModel):
    content_id: str = Field(min_length=1, max_length=120)
    project_name: str = Field(default="", max_length=120)
    topic_title: str = Field(min_length=1, max_length=100)
    caption_text: str = Field(default="", max_length=63206)
    content_type: str = Field(default="Post", max_length=40)
    schedule_date: str = Field(default="", max_length=40)
    media_url: str = ""
    thumbnail_url: str = ""


def _norm_brand(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower())


def _match_company_id(c, project_name: str) -> int:
    from difflib import SequenceMatcher

    brand_name = (project_name or "").strip()[:120]
    if not brand_name:
        return 0
    clean_brand = re.sub(
        r"\s*-\s*(?:creative|marketing)$", "", brand_name, flags=re.I
    ).strip()
    for candidate in (brand_name, clean_brand):
        if candidate:
            row = c.execute(
                "SELECT id FROM companies WHERE id>0 AND fold(name)=fold(?)",
                (candidate,),
            ).fetchone()
            if row:
                return row[0]

    target_norm = _norm_brand(clean_brand or brand_name)
    if not target_norm:
        return 0
    companies = c.execute("SELECT id, name FROM companies WHERE id>0").fetchall()
    # 1. Exact normalized match
    for r in companies:
        if _norm_brand(r["name"]) == target_norm:
            return r["id"]
    # 2. Full token-subset match (e.g. "HK Career" -> "HK DigiVerse Career")
    target_tokens = set(re.findall(r"[a-z0-9]+", (clean_brand or brand_name).lower()))
    token_matches = []
    for r in companies:
        c_tokens = set(re.findall(r"[a-z0-9]+", (r["name"] or "").lower()))
        if c_tokens and c_tokens.issubset(target_tokens):
            # Prefer specific non-generic tokens (e.g. "career" over "hk")
            score = (len(c_tokens), sum(len(t) for t in c_tokens))
            token_matches.append((score, r["id"]))
    if token_matches:
        token_matches.sort(reverse=True)
        return token_matches[0][1]
    # 3. Prefix / substring match (prefer longest matching company name)
    prefix_matches = []
    for r in companies:
        cn = _norm_brand(r["name"])
        if len(cn) >= 3 and (target_norm.startswith(cn) or cn.startswith(target_norm) or cn in target_norm):
            prefix_matches.append((len(cn), r["id"]))
    if prefix_matches:
        prefix_matches.sort(reverse=True)
        return prefix_matches[0][1]
    # 3. Fuzzy match (e.g. AhamVeda vs Ahem Veda)
    best_score, best_id = 0.0, 0
    for r in companies:
        cn = _norm_brand(r["name"])
        if not cn:
            continue
        score = SequenceMatcher(None, target_norm, cn).ratio()
        if score > best_score:
            best_score, best_id = score, r["id"]
    return best_id if best_score >= 0.80 else 0


@router.post("/hrms/prepare")
def prepare_from_hrms(b: HrmsPrepareRequest, u=Depends(editor)):
    base, _ = _hrms_config()
    with db() as c:
        company_id = _match_company_id(c, b.project_name)

    ct = (b.content_type or "Post").strip().lower()
    mapped_kind: Literal["image", "reel", "story", "video", "text"]
    if ct == "reel":
        mapped_kind = "reel"
    elif ct == "story":
        mapped_kind = "story"
    elif b.media_url.strip():
        mapped_kind = "image"
    else:
        mapped_kind = "text"

    media_obj = None
    extra_media: list[dict] = []
    if b.media_url.strip():
        media_kind: Literal["", "image", "video", "story", "reel"] = (
            "reel" if mapped_kind == "reel" else "story" if mapped_kind == "story" else ""
        )
        urls = expand_media_download_urls(b.media_url, base)
        downloaded: list[dict] = []
        for idx, u_item in enumerate(urls):
            mid, is_video, _ = download_remote_media(
                u_item,
                base,
                company_id,
                0,
                b.topic_title,
                media_kind,
            )
            if idx == 0 and is_video and mapped_kind == "image":
                mapped_kind = "reel"
            with db() as c:
                m = c.execute("SELECT * FROM media WHERE id=?", (mid,)).fetchone()
                if m:
                    downloaded.append(dict(m))
        if downloaded:
            media_obj = downloaded[0]
            extra_media = downloaded[1:]

    thumbnail_data = ""
    if b.thumbnail_url.strip():
        thumbnail_data = download_remote_thumbnail(b.thumbnail_url, base, b.content_id)

    date_part = (b.schedule_date or datetime.now().strftime("%Y-%m-%d")).split("T")[0]
    return {
        "company_id": company_id,
        "kind": mapped_kind,
        "title": b.topic_title.strip()[:100],
        "caption": b.caption_text,
        "date": date_part,
        "media": media_obj,
        "extra_media": extra_media,
        "thumbnail": thumbnail_data,
        "hrms_content_id": b.content_id,
    }


@router.post("/hrms/import")
def import_from_hrms(b: HrmsImportRequest, u=Depends(editor)):
    base, _ = _hrms_config()
    if b.action != "draft" and not b.accounts:
        raise HTTPException(422, "Select at least one destination account.")

    # Resolve or auto-create brand/company
    with db(True) as c:
        company_id = b.company_id
        if not company_id:
            brand_name = (b.project_name or "HRMS Brand").strip()[:80]
            row = c.execute(
                "SELECT id FROM companies WHERE fold(name)=fold(?)", (brand_name,)
            ).fetchone()
            if row:
                company_id = row[0]
            else:
                company_id = c.execute(
                    "INSERT INTO companies(name) VALUES(?)", (brand_name,)
                ).lastrowid

    # Compute due timestamp
    if b.action == "now":
        due = now()
    else:
        try:
            date_part = (b.schedule_date or datetime.now().strftime("%Y-%m-%d")).split("T")[0]
            dt = datetime.strptime(f"{date_part} {b.schedule_time}", "%Y-%m-%d %H:%M")
            due = int(dt.timestamp())
        except ValueError:
            due = now() + 3600
        if b.action == "schedule" and due <= now():
            due = now() + 300

    # Map HRMS content_type -> Planner kind
    ct = (b.content_type or "Post").strip().lower()
    mapped_kind: Literal["image", "reel", "story", "video", "text"]
    if ct == "reel":
        mapped_kind = "reel"
    elif ct == "story":
        mapped_kind = "story"
    elif b.media_url.strip():
        mapped_kind = "image"
    else:
        mapped_kind = "text"

    media_id: str | None = None
    reused_media = False
    if b.media_url.strip():
        media_kind: Literal["", "image", "video", "story", "reel"] = (
            "reel" if mapped_kind == "reel" else "story" if mapped_kind == "story" else ""
        )
        media_id, is_video, reused_media = download_remote_media(
            b.media_url,
            base,
            company_id,
            b.accounts[0] if b.accounts else 0,
            b.topic_title,
            media_kind,
        )
        if is_video and mapped_kind == "image":
            mapped_kind = "reel"

    thumbnail_data = ""
    if b.thumbnail_url.strip():
        thumbnail_data = download_remote_thumbnail(b.thumbnail_url, base, b.content_id)

    draft = b.action == "draft"
    post_payload = PostSchema(
        title=b.topic_title.strip(),
        caption=b.caption_text,
        kind=mapped_kind,
        media=media_id,
        accounts=b.accounts,
        due=due,
        privacy="private",
        kids=False,
        thumbnail=thumbnail_data,
        action=b.action,
    )
    try:
        with db(True) as c:
            m_row = c.execute("SELECT * FROM media WHERE id=?", (media_id,)).fetchone() if media_id else None
            if mapped_kind == "text" and m_row:
                raise HTTPException(422, "Text posts cannot have media.")
            if not draft and mapped_kind != "text" and not m_row:
                raise HTTPException(422, "Media file is required before scheduling.")
            for acc_id in b.accounts:
                a = c.execute("SELECT * FROM accounts WHERE id=?", (acc_id,)).fetchone()
                if not a:
                    raise HTTPException(422, "Selected account not found")
                if not draft and mapped_kind == "text" and not b.caption_text.strip():
                    raise HTTPException(422, f"Write post text for {a['name']}.")
                if b.action == "schedule" and due <= now():
                    raise HTTPException(422, f"{a['name']} needs a future date and time.")
                validate_post(post_payload, m_row, a)

            post_id = c.execute(
                """INSERT INTO posts(title,caption,kind,media,due,privacy,kids,thumbnail,owner,hrms_content_id)
                   VALUES(?,?,?,?,?,?,?,?,?,?)""",
                (
                    b.topic_title.strip(),
                    b.caption_text,
                    mapped_kind,
                    media_id,
                    due,
                    "private",
                    0,
                    thumbnail_data,
                    u["id"],
                    b.content_id,
                ),
            ).lastrowid

            c.executemany(
                "INSERT INTO deliveries(post,account,status,updated) VALUES(?,?,?,?)",
                [(post_id, acc_id, "draft" if draft else "scheduled", now()) for acc_id in b.accounts],
            )
    except HTTPException:
        if media_id and not reused_media:
            with db(True) as c:
                c.execute("DELETE FROM media_info WHERE media=?", (media_id,))
                c.execute("DELETE FROM media WHERE id=?", (media_id,))
            path({"id": media_id, "video": False}).unlink(missing_ok=True)
            path({"id": media_id, "video": True}).unlink(missing_ok=True)
            thumb(media_id).unlink(missing_ok=True)
        raise

    cache_del("workspace")
    cache_bump("posts:v")
    async_sync_mongo()
    return {
        "id": post_id,
        "company_id": company_id,
        "media_id": media_id,
        "kind": mapped_kind,
        "due": due,
    }
