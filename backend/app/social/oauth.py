import base64
import hashlib
import secrets
from os import getenv
from urllib.parse import urlencode

from app.core.config import GRAPH, SITE
from app.db.database import q
from app.social import ProviderError, check, now, seal, unseal

META = (
    "https://www.facebook.com/" + GRAPH.split("/")[-1] + "/dialog/oauth",
    GRAPH + "/oauth/access_token",
)
PROVIDERS = {
    "facebook": (
        *META,
        getenv(
            "FACEBOOK_SCOPES",
            "pages_show_list,pages_read_engagement,pages_manage_posts,pages_manage_engagement,business_management",
        ),
    ),
    "instagram": (
        "https://www.instagram.com/oauth/authorize",
        "https://api.instagram.com/oauth/access_token",
        "instagram_business_basic,instagram_business_content_publish,instagram_business_manage_insights",
    ),
    "linkedin": (
        "https://www.linkedin.com/oauth/v2/authorization",
        "https://www.linkedin.com/oauth/v2/accessToken",
        "openid profile w_member_social",
    ),
    "youtube": (
        "https://accounts.google.com/o/oauth2/v2/auth",
        "https://oauth2.googleapis.com/token",
        "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly",
    ),
    "x": (
        "https://threads.net/oauth/authorize",
        "https://graph.threads.net/oauth/access_token",
        "threads_basic,threads_content_publish",
    ),
    "pinterest": (
        "https://www.pinterest.com/oauth/",
        "https://api.pinterest.com/v5/oauth/token",
        "boards:read,boards:write,pins:read,pins:write,user_accounts:read",
    ),
}
CALLBACK = SITE + "/api/connect/callback"


def keys(n):
    if n == "instagram":
        ig_pair = (
            getenv("INSTAGRAM_CLIENT_ID") or getenv("INSTAGRAM_APP_ID"),
            getenv("INSTAGRAM_CLIENT_SECRET") or getenv("INSTAGRAM_APP_SECRET"),
        )
        if any(ig_pair):
            return ig_pair
    if n == "x":
        th_pair = (
            getenv("THREADS_CLIENT_ID") or getenv("THREADS_APP_ID"),
            getenv("THREADS_CLIENT_SECRET") or getenv("THREADS_APP_SECRET"),
        )
        if any(th_pair):
            return th_pair
    prefix = {"instagram": "META", "facebook": "META", "youtube": "GOOGLE"}.get(
        n, n.upper()
    )
    pair = (getenv(prefix + "_CLIENT_ID"), getenv(prefix + "_CLIENT_SECRET"))
    if any(pair):
        return pair
    if prefix == "META":
        return (
            getenv("FACEBOOK_CLIENT_ID") or getenv("FACEBOOK_APP_ID"),
            getenv("FACEBOOK_CLIENT_SECRET") or getenv("FACEBOOK_APP_SECRET"),
        )
    if prefix == "GOOGLE":
        return getenv("YOUTUBE_CLIENT_ID"), getenv("YOUTUBE_CLIENT_SECRET")
    return pair


def start(n, org, company, owner, invite: bool = False):
    url, _, scope = PROVIDERS[n]
    state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(48)
    if n == "linkedin" and org:
        scope = "openid profile w_organization_social"
    params = dict(
        client_id=keys(n)[0],
        scope=scope,
        response_type="code",
        redirect_uri=CALLBACK,
        state=state,
    )
    if n == "facebook":
        if getenv("META_CONFIG_ID"):
            params["config_id"] = getenv("META_CONFIG_ID")
            params.pop("scope", None)
        else:
            params["auth_type"] = "rerequest"
    if n == "youtube":
        params.update(access_type="offline", prompt="consent select_account")
    q("DELETE FROM flows WHERE expires<?", now())
    q(
        "INSERT INTO flows VALUES(?,?,?,?)",
        state,
        owner,
        now() + 600,
        seal(dict(n=n, org=org, company=company, verifier=verifier, invite=invite)),
    )
    return url + "?" + urlencode(params)


def exchange(client, n, body):
    cid, secret = keys(n)
    if n == "pinterest":
        req_body = dict(body)
        if req_body.get("grant_type") == "refresh_token":
            req_body["scope"] = PROVIDERS["pinterest"][2]
        response = check(
            client.post(PROVIDERS[n][1], data=req_body, auth=(cid or "", secret or ""))
        ).json()
    else:
        body.update(client_id=cid, client_secret=secret)
        response = check(client.post(PROVIDERS[n][1], data=body)).json()
    if "access_token" not in response:
        raise ProviderError("Token missing")
    return response


def discover(client, flow, code):
    n = flow["n"]
    body = dict(code=code, redirect_uri=CALLBACK, grant_type="authorization_code")
    if n == "x":
        body["code_verifier"] = flow["verifier"]
    data = exchange(client, n, body)
    token = data["access_token"]
    if n == "instagram":
        _, secret = keys("instagram")
        long = check(
            client.get(
                "https://graph.instagram.com/access_token",
                params=dict(
                    grant_type="ig_exchange_token",
                    client_secret=secret,
                    access_token=token,
                ),
            )
        ).json()
        long_token = long.get("access_token", token)
        expires = now() + int(long.get("expires_in", 5184000))
        me = check(
            client.get(
                "https://graph.instagram.com/me",
                params=dict(fields="user_id,username,profile_picture_url", access_token=long_token),
            )
        ).json()
        yield (
            str(me.get("user_id") or me["id"]),
            me.get("username") or "Instagram",
            {"access_token": long_token},
            expires,
            me.get("profile_picture_url", ""),
        )
        return
    if n == "facebook":
        long = exchange(
            client, n, dict(grant_type="fb_exchange_token", fb_exchange_token=token)
        )
        fields = "id,name,access_token,picture{url}"
        params = dict(fields=fields, limit=100)
        for _ in range(20):
            pages = check(
                client.get(
                    GRAPH + "/me/accounts",
                    params=params,
                    headers={"Authorization": "Bearer " + long["access_token"]},
                )
            ).json()
            for p in pages.get("data", []):
                if p.get("access_token"):
                    pic = (
                        ((p.get("picture") or {}).get("data") or {}).get("url")
                        or f"https://graph.facebook.com/{p['id']}/picture?type=normal"
                    )
                    yield (
                        p["id"],
                        p["name"],
                        {"access_token": p["access_token"]},
                        0,
                        pic,
                    )
            paging = pages.get("paging", {})
            if not paging.get("next"):
                break
            params["after"] = paging["cursors"]["after"]
        return

    def get(url, **params):
        return check(
            client.get(url, params=params, headers={"Authorization": "Bearer " + token})
        ).json()

    expires = now() + int(data.get("expires_in", 3600))
    if n == "youtube":
        for channel in get(
            "https://www.googleapis.com/youtube/v3/channels",
            part="snippet",
            mine="true",
        ).get("items", []):
            thumbs = channel["snippet"].get("thumbnails", {})
            thumb = (
                (thumbs.get("medium") or thumbs.get("high") or thumbs.get("default") or {}).get("url", "")
            )
            yield channel["id"], channel["snippet"]["title"], data, expires, thumb
    elif n == "linkedin":
        user = get("https://api.linkedin.com/v2/userinfo")
        org = flow["org"]
        yield (
            ("urn:li:organization:" + org if org else "urn:li:person:" + user["sub"]),
            ("Page " + org if org else user.get("name", "LinkedIn member")),
            data,
            expires,
            user.get("picture", ""),
        )
    elif n == "x":
        _, secret = keys("x")
        long = check(
            client.get(
                "https://graph.threads.net/access_token",
                params=dict(
                    grant_type="th_exchange_token",
                    client_secret=secret,
                    access_token=token,
                ),
            )
        ).json()
        long_token = long.get("access_token", token)
        th_expires = now() + int(long.get("expires_in", 5184000))
        user = check(
            client.get(
                "https://graph.threads.net/v1.0/me",
                params=dict(
                    fields="id,username,threads_profile_picture_url",
                    access_token=long_token,
                ),
            )
        ).json()
        yield (
            user["id"],
            "@" + user["username"],
            {"access_token": long_token},
            th_expires,
            user.get("threads_profile_picture_url", ""),
        )
    elif n == "pinterest":
        user = get("https://api.pinterest.com/v5/user_account")
        uname = user.get("username") or str(user.get("id") or "Pinterest")
        yield (
            str(user.get("id") or uname),
            uname,
            data,
            expires,
            user.get("profile_image", "") or "",
        )


def fetch_avatar(client, account) -> str:
    n = account["network"]
    tok = bearer(client, account)
    if n == "instagram":
        ig_graph = "https://graph.instagram.com" if tok.startswith("IG") else GRAPH
        me = check(
            client.get(
                ig_graph + "/me",
                params=dict(fields="profile_picture_url", access_token=tok),
            )
        ).json()
        return me.get("profile_picture_url", "")
    if n == "facebook":
        res = check(
            client.get(
                GRAPH + "/" + account["external"],
                params=dict(fields="picture{url}"),
                headers={"Authorization": "Bearer " + tok},
            )
        ).json()
        return ((res.get("picture") or {}).get("data") or {}).get("url", "")
    if n == "youtube":
        items = check(
            client.get(
                "https://www.googleapis.com/youtube/v3/channels",
                params=dict(part="snippet", mine="true"),
                headers={"Authorization": "Bearer " + tok},
            )
        ).json().get("items", [])
        if items:
            thumbs = items[0]["snippet"].get("thumbnails", {})
            return (thumbs.get("medium") or thumbs.get("high") or thumbs.get("default") or {}).get("url", "")
        return ""
    if n == "linkedin":
        user = check(
            client.get(
                "https://api.linkedin.com/v2/userinfo",
                headers={"Authorization": "Bearer " + tok},
            )
        ).json()
        return user.get("picture", "")
    if n == "x":
        user = check(
            client.get(
                "https://graph.threads.net/v1.0/me",
                params=dict(fields="threads_profile_picture_url", access_token=tok),
            )
        ).json()
        return user.get("threads_profile_picture_url", "")
    if n == "pinterest":
        user = check(
            client.get(
                "https://api.pinterest.com/v5/user_account",
                headers={"Authorization": "Bearer " + tok},
            )
        ).json()
        return user.get("profile_image", "") or ""
    return ""


def bearer(client, account):
    data = unseal(account["token"])
    if account["expires"] and account["expires"] <= now() + 180:
        if not data.get("refresh_token"):
            raise ProviderError("Access expired. Reconnect this account.")
        fresh = exchange(
            client,
            account["network"],
            dict(grant_type="refresh_token", refresh_token=data["refresh_token"]),
        )
        data.update(fresh)
        q(
            "UPDATE accounts SET token=?,expires=? WHERE id=? AND token=?",
            seal(data),
            now() + int(data.get("expires_in", 3600)),
            account["id"],
            account["token"],
        )
    return data["access_token"]
