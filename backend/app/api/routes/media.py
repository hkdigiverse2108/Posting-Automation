import json
import subprocess
import uuid
from pathlib import Path
from typing import Literal

import jwt
from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from PIL import Image, ImageEnhance, ImageFilter, ImageOps

from app.api.deps import editor, reader
from app.core.config import MAX_MB, MEDIA, SECRET, SITE
from app.db.database import db, q
from app.db.library import Filing, browse, file_under, folders
from app.db.mongo import async_sync_mongo
from app.social import now

router = APIRouter()


def path(m):
    return MEDIA / (m["id"] + (".mp4" if m["video"] else ".jpg"))


def thumb(i):
    return MEDIA / (i + ".thumb.jpg")


def story_fitted_path(m) -> Path:
    src = path(m)
    w, h = int(m.get("width") or 0), int(m.get("height") or 0)
    if w > 0 and h > 0 and 0.52 <= (w / h) <= 0.60:
        return src
    if not m["video"]:
        dest = MEDIA / (m["id"] + ".story.jpg")
        if dest.is_file():
            return dest
        try:
            with Image.open(src) as raw_img:
                img = ImageOps.exif_transpose(raw_img).convert("RGB")
                bg = ImageOps.fit(img, (1080, 1920), method=Image.Resampling.LANCZOS)
                bg = bg.filter(ImageFilter.GaussianBlur(radius=38))
                bg = ImageEnhance.Brightness(bg).enhance(0.58)
                fg = ImageOps.contain(img, (1040, 1760), method=Image.Resampling.LANCZOS)
                x = (1080 - fg.width) // 2
                y = (1920 - fg.height) // 2
                bg.paste(fg, (x, y))
                bg.save(dest, format="JPEG", quality=92)
            return dest
        except Exception:
            return src
    dest = MEDIA / (m["id"] + ".story.mp4")
    if dest.is_file():
        return dest
    tmp_out = MEDIA / (m["id"] + ".story.tmp.mp4")
    try:
        subprocess.run(
            [
                "ffmpeg",
                "-v",
                "error",
                "-i",
                str(src),
                "-filter_complex",
                "[0:v]split[a][b];"
                "[a]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,gblur=sigma=35,eq=brightness=-0.12[bg];"
                "[b]scale=1040:1760:force_original_aspect_ratio=decrease[fg];"
                "[bg][fg]overlay=(W-w)/2:(H-h)/2,format=yuv420p[v]",
                "-map",
                "[v]",
                "-map",
                "0:a?",
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "22",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-movflags",
                "+faststart",
                "-y",
                str(tmp_out),
            ],
            timeout=180,
            capture_output=True,
            check=True,
        )
        tmp_out.replace(dest)
        return dest
    except Exception:
        tmp_out.unlink(missing_ok=True)
        return src


def signed(i, story: bool = False, thumb_only: bool = False):
    m = fetch(i)
    ext = ".jpg" if thumb_only else (".mp4" if m["video"] else ".jpg")
    ticket = jwt.encode({"asset": i, "exp": now() + 7200}, SECRET, algorithm="HS256")
    parts = [f"ticket={ticket}"]
    if story:
        parts.append("story=1")
    if thumb_only:
        parts.append("thumb=1")
    return SITE + "/api/assets/" + i + ext + "?" + "&".join(parts)


def fetch(i):
    rows = q("SELECT * FROM media WHERE id=?", i)[0]
    if not rows:
        raise HTTPException(404, "Media missing")
    return rows[0]


@router.api_route("/assets/{i}", methods=["GET", "HEAD"])
def asset(i: str, ticket: str, story: int = 0, thumb_only: int = 0, thumb_flag: int = Query(0, alias="thumb")):
    clean_i = i.rsplit(".", 1)[0] if "." in i else i
    try:
        if jwt.decode(ticket, SECRET, algorithms=["HS256"])["asset"] != clean_i:
            raise ValueError
    except (jwt.PyJWTError, KeyError, ValueError):
        raise HTTPException(403, "Link expired")
    m = fetch(clean_i)
    if thumb_only or thumb_flag:
        tp = thumb(clean_i)
        if tp.is_file():
            return FileResponse(tp, media_type="image/jpeg")
    file_path = story_fitted_path(m) if story else path(m)
    return FileResponse(file_path, media_type="video/mp4" if m["video"] else "image/jpeg")


@router.get("/media/{i}")
def file(i: str, preview: bool = False, u=Depends(reader)):
    m = fetch(i)
    return FileResponse(thumb(i) if preview else path(m))


def inspect_video(tmp, i):
    def run(prog, *args, timeout_s=40):
        return subprocess.run(
            [
                prog,
                "-v",
                "error",
                "-protocol_whitelist",
                "file",
                "-f",
                "mov",
                "-i",
                str(tmp),
                *args,
            ],
            timeout=timeout_s,
            capture_output=True,
            check=True,
        ).stdout

    meta = json.loads(run("ffprobe", "-show_streams", "-show_format", "-of", "json"))
    v = next(x for x in meta["streams"] if x["codec_type"] == "video")
    w, h = v["width"], v["height"]
    duration = float(meta["format"]["duration"])
    if not (0 < duration <= 21600):
        raise HTTPException(
            422, "Video duration must be between 1 second and 6 hours."
        )

    needs_video = (
        v.get("codec_name") != "h264"
        or max(w, h) > 4096
        or v.get("pix_fmt") not in (None, "yuv420p")
    )
    needs_audio = any(
        x.get("codec_type") == "audio" and x.get("codec_name") != "aac"
        for x in meta["streams"]
    )
    converted = MEDIA / (i + ".h264.mp4")
    try:
        v_args = (
            [
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "22",
                "-pix_fmt",
                "yuv420p",
                *(
                    ["-vf", "scale='min(3840,iw)':-2"]
                    if max(w, h) > 4096
                    else []
                ),
            ]
            if needs_video
            else ["-c:v", "copy"]
        )
        a_args = ["-c:a", "aac", "-b:a", "192k"] if needs_audio else ["-c:a", "copy"]
        run(
            "ffmpeg",
            *v_args,
            *a_args,
            "-movflags",
            "+faststart",
            "-y",
            str(converted),
            timeout_s=300,
        )
        converted.replace(tmp)
    finally:
        converted.unlink(missing_ok=True)
    if needs_video or needs_audio:
        meta = json.loads(run("ffprobe", "-show_streams", "-show_format", "-of", "json"))
        v = next(x for x in meta["streams"] if x["codec_type"] == "video")
        w, h = v["width"], v["height"]
        duration = float(meta["format"]["duration"])

    for side in v.get("side_data_list", []):
        if side.get("rotation", 0) % 180:
            w, h = h, w
    run(
        "ffmpeg",
        "-frames:v",
        "1",
        "-vf",
        "scale=400:400:force_original_aspect_ratio=decrease",
        str(thumb(i)),
    )
    if not thumb(i).is_file():
        raise ValueError
    return w, h, duration


def save_media_from_tmp(
    tmp: Path,
    i: str,
    name: str,
    video: bool,
    company: int = 0,
    account: int = 0,
    title: str = "",
    kind: Literal["", "image", "video", "story", "reel"] = "",
):
    dest = path({"id": i, "video": video})
    if video:
        with tmp.open("rb") as raw:
            if raw.read(12)[4:8] != b"ftyp":
                raise HTTPException(422, "Choose an MP4 video")
        w, h, duration = inspect_video(tmp, i)
        tmp.replace(dest)
    else:
        Image.MAX_IMAGE_PIXELS = 150_000_000
        with Image.open(tmp, formats=["JPEG", "PNG", "WEBP"]) as img:
            if img.width * img.height > 150_000_000:
                raise HTTPException(422, "Image exceeds 150 megapixels")
            img = ImageOps.exif_transpose(img)
            img.thumbnail((4096, 4096), Image.Resampling.LANCZOS)
            img = img.convert("RGBA")
            rgb = Image.new("RGB", img.size, "white")
            rgb.paste(img, mask=img.getchannel("A"))
            rgb.thumbnail((4096, 4096))
            rgb.save(dest, quality=92)
            w, h = rgb.size
            rgb.thumbnail((400, 400))
            rgb.save(thumb(i), quality=84)
            duration = 0
    with db(True) as c:
        c.execute(
            "INSERT INTO media(id,name,video,size,width,height,duration,created,source_url) VALUES(?,?,?,?,?,?,?,?,?)",
            (i, name, video, dest.stat().st_size, w, h, duration, now(), ""),
        )
        if company or account or title or kind:
            file_under(
                c,
                i,
                video,
                Filing(company=company, account=account, title=title, kind=kind),
            )
    async_sync_mongo()
    return i


@router.post("/media")
def upload(
    file: UploadFile,
    company: int = Query(0, ge=0),
    account: int = Query(0, ge=0),
    title: str = Query("", max_length=150),
    kind: Literal["", "image", "video", "story", "reel"] = "",
    u=Depends(editor),
):
    i = uuid.uuid4().hex
    tmp = MEDIA / (i + ".tmp")
    name = Path(file.filename or "upload").name[:180]
    video = name.lower().endswith((".mp4", ".mov"))
    try:
        with tmp.open("wb") as f:
            while block := file.file.read(1024 * 1024):
                f.write(block)
                if f.tell() > MAX_MB * 1024**2:
                    raise HTTPException(413, f"Upload limit is {MAX_MB} MB")
        save_media_from_tmp(tmp, i, name, video, company, account, title, kind)
    except Exception as exc:
        path({"id": i, "video": video}).unlink(missing_ok=True)
        thumb(i).unlink(missing_ok=True)
        if isinstance(exc, HTTPException):
            raise
        raise HTTPException(
            422,
            "Could not read media. Use JPG, PNG, WebP or H.264 MP4. Check FFmpeg is installed.",
        ) from exc
    finally:
        tmp.unlink(missing_ok=True)
    async_sync_mongo()
    return fetch(i)


@router.get("/media")
def library(search: str = "", offset: int = Query(0, ge=0), u=Depends(reader)):
    return q(
        "SELECT * FROM media WHERE instr(fold(name),?) ORDER BY created DESC,id LIMIT 40 OFFSET ?",
        search.casefold(),
        offset,
    )[0]


@router.delete("/media/{i}")
def remove(i: str, u=Depends(editor)):
    m = fetch(i)
    with db(True) as c:
        if c.execute("SELECT 1 FROM posts WHERE media=?", (i,)).fetchone():
            raise HTTPException(409, "Media is used by a calendar post")
        c.execute("DELETE FROM media WHERE id=?", (i,))
    path(m).unlink(missing_ok=True)
    thumb(i).unlink(missing_ok=True)
    async_sync_mongo()


@router.get("/library/folders")
def folder_counts(u=Depends(reader)):
    with db() as c:
        return folders(c)


@router.get("/library")
def catalog(
    search: str = Query("", max_length=200),
    company: int = 0,
    account: int = 0,
    kind: str = "",
    network: str = "",
    unfiled: bool = False,
    start: int = 0,
    end: int = 32503680000,
    order: Literal["recent", "oldest", "name"] = "recent",
    offset: int = Query(0, ge=0),
    limit: int = Query(24, ge=1, le=100),
    u=Depends(reader),
):
    with db() as c:
        return browse(
            c,
            search=search,
            company=company,
            account=account,
            kind=kind,
            network=network,
            unfiled=unfiled,
            start=start,
            end=end,
            order=order,
            offset=offset,
            limit=limit,
        )


@router.put("/media/{i}")
def organise(i: str, b: Filing, u=Depends(editor)):
    with db(True) as c:
        m = c.execute("SELECT video FROM media WHERE id=?", (i,)).fetchone()
        if not m:
            raise HTTPException(404, "Media missing")
        file_under(c, i, m["video"], b)
    return {"revision": b.revision + 1}
