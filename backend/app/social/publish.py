"""One delivery per call. Only report what the provider has acknowledged."""

import base64
import json
import logging
import re
import time
from urllib.parse import quote, urlsplit

from app.api.routes.media import path, signed, story_fitted_path
from app.api.routes.posts import signed_post_thumbnail
from app.core.config import GRAPH, LI_VERSION
from app.social import ProviderError, check
from app.social.oauth import bearer


def _decode_thumb(p):
    from app.api.routes.posts import read_post_thumb_bytes

    return read_post_thumb_bytes(p.get("thumbnail") or "")


def upload_url(url, *domains):
    parsed = urlsplit(url)
    if parsed.scheme != "https" or not any(
        parsed.hostname == d or (parsed.hostname or "").endswith("." + d)
        for d in domains
    ):
        raise ProviderError("Unexpected upload host.")
    return url


def poll(read, success, failure):
    for _ in range(60):
        state = read()
        if state in success:
            return
        if state in failure:
            raise ProviderError(
                "Processing failed. Check the file format and duration."
            )
        time.sleep(5)
    raise ProviderError("Processing timed out before publication. Check the provider.")


def instagram(c, a, p, m, t):
    ig_graph = GRAPH.replace("graph.facebook.com", "graph.instagram.com") if t.startswith("IG") else GRAPH
    root = ig_graph + "/" + a["external"]
    h = {"Authorization": "Bearer " + t}
    items = p.get("media_items") or ([m] if m else [])
    s = p.get("account_settings") or {}
    collabs = [
        u.strip().lstrip("@")
        for u in str(s.get("collaborators") or "").split(",")
        if u.strip().lstrip("@")
    ][:3]

    def wait_container(cid: str):
        for _ in range(60):
            data = check(
                c.get(
                    ig_graph + "/" + cid,
                    headers=h,
                    params={"fields": "status_code,status"},
                )
            ).json()
            state = data.get("status_code")
            if state == "FINISHED":
                return
            if state in ("ERROR", "EXPIRED"):
                logging.warning("Instagram container %s failed: %s", cid, data)
                detail = str(data.get("status") or "").strip()
                raise ProviderError(
                    f"Processing failed: {detail}"
                    if detail and detail != state
                    else "Processing failed: Instagram rejected the video/cover format (check H.264/AAC, aspect ratio, or cover image)."
                )
            time.sleep(5)
        raise ProviderError("Processing timed out before publication. Check the provider.")

    if len(items) > 1 and p["kind"] != "story":
        child_ids = []
        for item in items[:10]:
            is_vid = bool(item["video"])
            child_opts = {
                "video_url" if is_vid else "image_url": signed(item["id"]),
                "is_carousel_item": "true",
            }
            if is_vid:
                child_opts["media_type"] = "VIDEO"
            cid = check(c.post(root + "/media", headers=h, data=child_opts)).json()["id"]
            wait_container(cid)
            child_ids.append(cid)
        carousel_opts = {
            "media_type": "CAROUSEL",
            "children": ",".join(child_ids),
            "caption": p["caption"],
        }
        if collabs:
            carousel_opts["collaborators"] = json.dumps(collabs)
        container = check(
            c.post(root + "/media", headers=h, data=carousel_opts)
        ).json()["id"]
        wait_container(container)
    else:
        video = m["video"]
        is_story = p["kind"] == "story"
        if is_story:
            # Pre-generate 9:16 story asset before Meta fetches the URL so it never times out
            story_fitted_path(m)
        options = {"video_url" if video else "image_url": signed(m["id"], story=is_story)}
        if is_story:
            options["media_type"] = "STORIES"
        else:
            options["caption"] = p["caption"]
            if collabs:
                options["collaborators"] = json.dumps(collabs)
            if video:
                options.update(media_type="REELS", share_to_feed="true")
                if s.get("trialReel"):
                    options["trial_params"] = json.dumps(
                        {"graduation_strategy": "SS_PERFORMANCE"}
                    )
                if _decode_thumb(p):
                    options["cover_url"] = signed_post_thumbnail(p["id"])
                else:
                    options["thumb_offset"] = "0"
        try:
            resp = c.post(root + "/media", headers=h, data=options)
            if not resp.is_success and (resp.status_code in (502, 503, 504) or "timeout" in resp.text.lower()):
                time.sleep(3)
                resp = c.post(root + "/media", headers=h, data=options)
            container = check(resp).json()["id"]
            wait_container(container)
        except ProviderError as first_err:
            if not (video and p["kind"] != "story" and not t.startswith("IG")):
                raise
            try:
                resumable_opts = {k: v for k, v in options.items() if k != "video_url"}
                resumable_opts["upload_type"] = "resumable"
                init_ig = check(c.post(root + "/media", headers=h, data=resumable_opts)).json()
                container = init_ig["id"]
                up_uri = upload_url(
                    init_ig.get("uri") or f"https://rupload.facebook.com/ig-api-upload/{container}",
                    "facebook.com",
                    "instagram.com",
                )
                with path(m).open("rb") as f:
                    check(
                        c.post(
                            up_uri,
                            content=f,
                            headers={
                                "Authorization": "OAuth " + t,
                                "offset": "0",
                                "file_size": str(m["size"]),
                                "Content-Length": str(m["size"]),
                                "Content-Type": "application/octet-stream",
                            },
                        )
                    )
                wait_container(container)
            except Exception:
                raise first_err

    remote = check(
        c.post(root + "/media_publish", headers=h, data={"creation_id": container})
    ).json()["id"]
    try:
        perma = check(
            c.get(ig_graph + "/" + remote, headers=h, params={"fields": "permalink"})
        ).json().get("permalink")
        if perma:
            return "published", perma
    except Exception:
        pass
    if p["kind"] == "story":
        try:
            uname = check(
                c.get(ig_graph + "/" + a["external"], headers=h, params={"fields": "username"})
            ).json().get("username")
            if uname:
                return "published", f"https://www.instagram.com/stories/{uname}/{remote}/"
        except Exception:
            pass
    return "published", remote


def facebook(c, a, p, m, t):
    root = GRAPH + "/" + a["external"] + "/"

    def post(edge, **data):
        for attempt in range(2):
            resp = c.post(root + edge, data=data, headers={"Authorization": "Bearer " + t})
            if resp.status_code in (502, 503, 504) and attempt == 0:
                time.sleep(2)
                continue
            result = check(resp).json()
            if result.get("success") is False or "error" in result:
                raise ProviderError("Page rejected publication.")
            return result

    def with_permalink(remote_id):
        try:
            perma = check(
                c.get(
                    GRAPH + "/" + remote_id,
                    headers={"Authorization": "Bearer " + t},
                    params={"fields": "permalink_url"},
                )
            ).json().get("permalink_url")
            if perma:
                if perma.startswith("/"):
                    perma = "https://www.facebook.com" + perma
                return perma
        except Exception:
            pass
        return remote_id

    story = p["kind"] == "story"
    items = p.get("media_items") or ([m] if m else [])
    if len(items) > 1 and not story and all(not item["video"] for item in items):
        attached = {}
        for idx, item in enumerate(items[:10]):
            pid = post("photos", published="false", url=signed(item["id"]))["id"]
            attached[f"attached_media[{idx}]"] = json.dumps({"media_fbid": pid})
        return "published", with_permalink(
            post("feed", message=p["caption"], **attached)["id"]
        )
    if not m:
        feed_kw = {"message": p["caption"]}
        emb = str((p.get("account_settings") or {}).get("embeddedUrl") or "").strip()
        if emb.startswith("http"):
            feed_kw["link"] = emb
        return "published", with_permalink(post("feed", **feed_kw)["id"])
    if not m["video"]:
        if story:
            story_fitted_path(m)
            photo = post("photos", published="false", url=signed(m["id"], story=True))["id"]
            sid = post("photo_stories", photo_id=photo)["post_id"]
            surl = with_permalink(sid)
            if not str(surl).startswith("http"):
                surl = f"https://www.facebook.com/stories/{a['external']}/"
            return "submitted", surl
        result = post("photos", url=signed(m["id"]), message=p["caption"])
        return "published", with_permalink(result.get("post_id") or result["id"])
    def apply_fb_thumb(video_id: str):
        decoded = _decode_thumb(p)
        if not decoded:
            return
        ctype, img_bytes = decoded
        try:
            check(
                c.post(
                    f"{GRAPH}/{video_id}/thumbnails",
                    headers={"Authorization": "Bearer " + t},
                    data={"is_preferred": "true"},
                    files={"source": ("cover.jpg", img_bytes, ctype)},
                )
            )
        except Exception as exc:
            logging.warning("Facebook thumbnail upload skipped for %s: %s", video_id, exc)

    is_valid_fb_reel = (
        p["kind"] == "reel"
        and 3 <= float(m.get("duration") or 0) <= 90
        and int(m.get("width") or 0) >= 360
        and int(m.get("height") or 0) > 0
        and 0.45 <= (int(m["width"]) / int(m["height"])) <= 0.85
    )
    if p["kind"] == "video" or (p["kind"] == "reel" and not is_valid_fb_reel):
        vtitle = str((p.get("account_settings") or {}).get("videoTitle") or "").strip()
        v_kw = {"file_url": signed(m["id"]), "description": p["caption"]}
        if vtitle:
            v_kw["title"] = vtitle
        vid = post("videos", **v_kw)["id"]
        apply_fb_thumb(vid)
        return "submitted", with_permalink(vid)
    edge = "video_stories" if story else "video_reels"
    init = post(edge, upload_phase="start")
    video = init["video_id"]
    vid_file = story_fitted_path(m) if story else path(m)
    vid_size = vid_file.stat().st_size
    with vid_file.open("rb") as f:
        r = check(
            c.post(
                upload_url(init["upload_url"], "facebook.com"),
                content=f,
                headers={
                    "Authorization": "OAuth " + t,
                    "offset": "0",
                    "file_size": str(vid_size),
                    "Content-Length": str(vid_size),
                    "Content-Type": "application/octet-stream",
                },
            )
        )
        if not r.json().get("success"):
            raise ProviderError("Video transfer failed.")
    params = {} if story else {"video_state": "PUBLISHED", "description": p["caption"]}
    result = post(edge, upload_phase="finish", video_id=video, **params)
    if not result.get("success") and not result.get("post_id"):
        raise ProviderError("Page did not confirm submission.")
    if not story:
        apply_fb_thumb(video)
    rid = result.get("post_id", video)
    if story:
        surl = with_permalink(rid)
        if not str(surl).startswith("http"):
            surl = f"https://www.facebook.com/stories/{a['external']}/"
        return "submitted", surl
    return "submitted", with_permalink(rid)


def linkedin(c, a, p, m, t):
    root = "https://api.linkedin.com/rest/"
    auth = {"Authorization": "Bearer " + t}
    headers = {
        **auth,
        "LinkedIn-Version": LI_VERSION,
        "X-Restli-Protocol-Version": "2.0.0",
    }
    owner = a["external"]

    def post(edge, data):
        return check(c.post(root + edge, json=data, headers=headers))

    # LinkedIn commentary uses reserved characters for rich-text markup.
    text = re.sub(r"([\\|{}@\[\]()<>#*_~])", r"\\\1", p["caption"])
    s = p.get("account_settings") or {}
    vis = s.get("visibility") if s.get("visibility") in ("PUBLIC", "CONNECTIONS") else "PUBLIC"
    payload = dict(
        author=owner,
        commentary=text,
        visibility=vis,
        distribution=dict(
            feedDistribution="MAIN_FEED",
            targetEntities=[],
            thirdPartyDistributionChannels=[],
        ),
        lifecycleState="PUBLISHED",
        isReshareDisabledByAuthor=False,
    )
    items = p.get("media_items") or ([m] if m else [])
    if len(items) > 1 and all(not item["video"] for item in items):
        image_urns = []
        for item in items[:20]:
            value = post(
                "images?action=initializeUpload",
                {"initializeUploadRequest": {"owner": owner}},
            ).json()["value"]
            urn = value["image"]
            with path(item).open("rb") as f:
                check(
                    c.put(
                        upload_url(value["uploadUrl"], "linkedin.com"),
                        headers={**auth, "Content-Type": "image/jpeg"},
                        content=f.read(),
                    )
                )
            image_urns.append(urn)
        payload["content"] = {
            "multiImage": {"images": [{"id": u} for u in image_urns]}
        }
    elif m:
        init = {"owner": owner}
        if m["video"]:
            init.update(
                fileSizeBytes=m["size"], uploadCaptions=False, uploadThumbnail=False
            )
        kind = "video" if m["video"] else "image"
        edge = kind + "s"
        value = post(
            edge + "?action=initializeUpload", {"initializeUploadRequest": init}
        ).json()["value"]
        urn = value[kind]
        with path(m).open("rb") as f:
            if m["video"]:
                parts = []
                for step in value["uploadInstructions"]:
                    f.seek(step["firstByte"])
                    content = f.read(step["lastByte"] - step["firstByte"] + 1)
                    r = check(
                        c.put(
                            upload_url(step["uploadUrl"], "linkedin.com"),
                            headers={"Content-Type": "application/octet-stream"},
                            content=content,
                        )
                    )
                    parts.append(r.headers["etag"].strip('"'))
                post(
                    "videos?action=finalizeUpload",
                    {
                        "finalizeUploadRequest": dict(
                            video=urn,
                            uploadToken=value.get("uploadToken", ""),
                            uploadedPartIds=parts,
                        )
                    },
                )
                poll(
                    lambda: check(
                        c.get(root + "videos/" + quote(urn, safe=""), headers=headers)
                    ).json()["status"],
                    {"AVAILABLE"},
                    {"PROCESSING_FAILED"},
                )
            else:
                check(
                    c.put(
                        upload_url(value["uploadUrl"], "linkedin.com"),
                        headers={**auth, "Content-Type": "image/jpeg"},
                        content=f.read(),
                    )
                )
        payload["content"] = {"media": {"id": urn, "title": p["title"]}}
    result = post("posts", payload)
    return "published", result.headers["x-restli-id"]


def youtube(c, a, p, m, t):
    h = {"Authorization": "Bearer " + t}
    s = p.get("account_settings") or {}
    yt_tags = [
        tg.strip()
        for tg in str(s.get("tags") or "").split(",")
        if tg.strip()
    ][:30]
    snippet = dict(
        title=p["title"],
        description=p["caption"],
        categoryId=str(s.get("categoryId") or "22"),
    )
    if yt_tags:
        snippet["tags"] = yt_tags
    metadata = dict(
        snippet=snippet,
        status=dict(
            privacyStatus=p["privacy"], selfDeclaredMadeForKids=bool(p["kids"])
        ),
    )
    result = check(
        c.post(
            "https://www.googleapis.com/upload/youtube/v3/videos",
            params={"uploadType": "resumable", "part": "snippet,status"},
            headers={
                **h,
                "X-Upload-Content-Type": "video/mp4",
                "X-Upload-Content-Length": str(m["size"]),
            },
            json=metadata,
        )
    )
    with path(m).open("rb") as f:
        r = check(
            c.put(
                upload_url(result.headers["location"], "googleapis.com"),
                content=f,
                headers={
                    **h,
                    "Content-Type": "video/mp4",
                    "Content-Length": str(m["size"]),
                },
            )
        )
    vid = r.json()["id"]
    decoded = _decode_thumb(p)
    if decoded:
        ctype, img_bytes = decoded
        c.post(
            "https://www.googleapis.com/upload/youtube/v3/thumbnails/set",
            params={"videoId": vid, "uploadType": "media"},
            headers={**h, "Content-Type": ctype},
            content=img_bytes,
        )
    return "submitted", vid


def x(c, a, p, m, t):
    th_base = "https://graph.threads.net/v1.0"
    root = f"{th_base}/{a['external']}"
    h = {"Authorization": "Bearer " + t}
    items = p.get("media_items") or ([m] if m else [])
    s = p.get("account_settings") or {}
    reply_ctrl = s.get("replyControl")
    valid_reply = reply_ctrl in ("everyone", "accounts_you_follow", "mentioned_only")

    def wait_threads_container(cid: str):
        poll(
            lambda: check(
                c.get(
                    f"{th_base}/{cid}",
                    headers=h,
                    params={"fields": "status,error_message"},
                )
            ).json().get("status"),
            {"FINISHED", "PUBLISHED"},
            {"ERROR", "EXPIRED"},
        )

    if len(items) > 1:
        child_ids = []
        for item in items[:20]:
            is_vid = bool(item["video"])
            child_opts = {
                "media_type": "VIDEO" if is_vid else "IMAGE",
                "video_url" if is_vid else "image_url": signed(item["id"]),
                "is_carousel_item": "true",
            }
            cid = check(c.post(f"{root}/threads", headers=h, data=child_opts)).json()["id"]
            wait_threads_container(cid)
            child_ids.append(cid)
        carousel_opts = {
            "media_type": "CAROUSEL",
            "children": ",".join(child_ids),
            "text": p["caption"],
        }
        if valid_reply:
            carousel_opts["reply_control"] = reply_ctrl
        container = check(
            c.post(f"{root}/threads", headers=h, data=carousel_opts)
        ).json()["id"]
        wait_threads_container(container)
    elif len(items) == 1:
        item = items[0]
        is_vid = bool(item["video"])
        opts = {
            "media_type": "VIDEO" if is_vid else "IMAGE",
            "video_url" if is_vid else "image_url": signed(item["id"]),
            "text": p["caption"],
        }
        if valid_reply:
            opts["reply_control"] = reply_ctrl
        container = check(c.post(f"{root}/threads", headers=h, data=opts)).json()["id"]
        wait_threads_container(container)
    else:
        t_opts = {"media_type": "TEXT", "text": p["caption"]}
        if valid_reply:
            t_opts["reply_control"] = reply_ctrl
        container = check(
            c.post(f"{root}/threads", headers=h, data=t_opts)
        ).json()["id"]

    remote = check(
        c.post(f"{root}/threads_publish", headers=h, data={"creation_id": container})
    ).json()["id"]
    try:
        perma = check(
            c.get(f"{th_base}/{remote}", headers=h, params={"fields": "permalink"})
        ).json().get("permalink")
        if perma:
            return "published", perma
    except Exception:
        pass
    return "published", remote


def pinterest(c, a, p, m, t):
    h = {"Authorization": "Bearer " + t}
    s = p.get("account_settings") or {}
    board_id = str(s.get("board") or "").strip()
    if not board_id:
        boards = check(
            c.get("https://api.pinterest.com/v5/boards", params={"page_size": 25}, headers=h)
        ).json().get("items") or []
        if boards:
            board_id = str(boards[0]["id"])
        else:
            created = check(
                c.post(
                    "https://api.pinterest.com/v5/boards",
                    headers={**h, "Content-Type": "application/json"},
                    json={"name": "Pins", "privacy": "PUBLIC"},
                )
            ).json()
            board_id = str(created["id"])

    pin_title = str(s.get("pinTitle") or p["title"] or "").strip()[:100]
    pin_link = str(s.get("pinLink") or "").strip()
    pin_body: dict = {
        "board_id": board_id,
        "description": (p["caption"] or "")[:500],
    }
    if pin_title:
        pin_body["title"] = pin_title
    if pin_link.startswith(("http://", "https://")):
        pin_body["link"] = pin_link

    items = p.get("media_items") or ([m] if m else [])
    if m and m["video"]:
        reg = check(
            c.post(
                "https://api.pinterest.com/v5/media",
                headers={**h, "Content-Type": "application/json"},
                json={"media_type": "video"},
            )
        ).json()
        up_url = upload_url(reg["upload_url"], "pinterest.com", "amazonaws.com", "pinimg.com")
        media_id = reg["media_id"]
        up_params = {k: str(v) for k, v in (reg.get("upload_parameters") or {}).items() if k}
        with path(m).open("rb") as f:
            up_res = c.post(
                up_url,
                data=up_params,
                files={"file": (path(m).name, f, "video/mp4")},
            )
            if up_res.status_code >= 400:
                raise ProviderError(f"Pinterest video upload failed (HTTP {up_res.status_code}).")
        poll(
            lambda: check(
                c.get(f"https://api.pinterest.com/v5/media/{media_id}", headers=h)
            ).json().get("status", ""),
            {"succeeded"},
            {"failed"},
        )
        cover_url = (
            signed_post_thumbnail(p["id"])
            if _decode_thumb(p)
            else signed(m["id"], thumb_only=True)
        )
        pin_body["media_source"] = {
            "source_type": "video_id",
            "media_id": media_id,
            "cover_image_url": cover_url,
        }
    elif len(items) > 1:
        pin_body["media_source"] = {
            "source_type": "multiple_image_urls",
            "items": [{"url": signed(it["id"])} for it in items[:5]],
        }
    elif m:
        pin_body["media_source"] = {
            "source_type": "image_url",
            "url": signed(m["id"]),
        }
    else:
        raise ProviderError("Pinterest requires an image or video.")

    pin = check(
        c.post(
            "https://api.pinterest.com/v5/pins",
            headers={**h, "Content-Type": "application/json"},
            json=pin_body,
        )
    ).json()
    pin_id = str(pin.get("id") or "")
    return "published", f"https://www.pinterest.com/pin/{pin_id}" if pin_id else pin_id


def build_release_url(network: str, remote: str, kind: str = "") -> str:
    remote = str(remote or "").strip()
    if not remote:
        return ""
    if remote.startswith("http://") or remote.startswith("https://"):
        return remote
    if network == "youtube":
        return (
            f"https://www.youtube.com/shorts/{remote}"
            if kind == "reel"
            else f"https://www.youtube.com/watch?v={remote}"
        )
    if network in ("x", "threads"):
        return f"https://www.threads.net/post/{remote}"
    if network == "linkedin":
        return f"https://www.linkedin.com/feed/update/{remote}"
    if network == "facebook":
        if "_" in remote:
            pid, post_id = remote.split("_", 1)
            return f"https://www.facebook.com/{pid}/posts/{post_id}"
        if kind == "story":
            return f"https://www.facebook.com/stories/{remote}/"
        if kind == "reel":
            return f"https://www.facebook.com/reel/{remote}"
        if kind == "video":
            return f"https://www.facebook.com/watch/?v={remote}"
        return f"https://www.facebook.com/{remote}"
    if network == "threads":
        return f"https://www.threads.net/post/{remote}"
    if network == "pinterest":
        return f"https://www.pinterest.com/pin/{remote}"
    return ""


def publish(client, account, post, media):
    adapter = {
        "youtube": youtube,
        "linkedin": linkedin,
        "facebook": facebook,
        "instagram": instagram,
        "x": x,
        "pinterest": pinterest,
    }[account["network"]]
    return adapter(client, account, post, media, bearer(client, account))
