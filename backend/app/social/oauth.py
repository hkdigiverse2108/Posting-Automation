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
    "facebook": (*META, "pages_show_list pages_read_engagement pages_manage_posts"),
    "instagram": (
        *META,
        "pages_show_list pages_read_engagement instagram_basic instagram_content_publish",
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
        "https://x.com/i/oauth2/authorize",
        "https://api.x.com/2/oauth2/token",
        "tweet.read tweet.write users.read media.write offline.access",
    ),
}
CALLBACK = SITE + "/api/connect/callback"


def keys(n):
    prefix = {"instagram": "META", "facebook": "META", "youtube": "GOOGLE"}.get(
        n, n.upper()
    )
    pair = (getenv(prefix + "_CLIENT_ID"), getenv(prefix + "_CLIENT_SECRET"))
    if any(pair):
        return pair
    if prefix == "META":
        return getenv("FACEBOOK_APP_ID"), getenv("FACEBOOK_APP_SECRET")
    if prefix == "GOOGLE":
        return getenv("YOUTUBE_CLIENT_ID"), getenv("YOUTUBE_CLIENT_SECRET")
    return pair


def start(n, org, company, owner):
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
    if n in ("instagram", "facebook") and getenv("META_CONFIG_ID"):
        params["config_id"] = getenv("META_CONFIG_ID")
        params.pop("scope")
    if n == "x":
        params.update(
            code_challenge=base64.urlsafe_b64encode(
                hashlib.sha256(verifier.encode()).digest()
            )
            .decode()
            .rstrip("="),
            code_challenge_method="S256",
        )
    if n == "youtube":
        params.update(access_type="offline", prompt="consent select_account")
    q("DELETE FROM flows WHERE expires<?", now())
    q(
        "INSERT INTO flows VALUES(?,?,?,?)",
        state,
        owner,
        now() + 600,
        seal(dict(n=n, org=org, company=company, verifier=verifier)),
    )
    return url + "?" + urlencode(params)


def exchange(client, n, body):
    cid, secret = keys(n)
    options = {}
    if n == "x":
        options["auth"] = (cid, secret)
    else:
        body.update(client_id=cid, client_secret=secret)
    response = check(client.post(PROVIDERS[n][1], data=body, **options)).json()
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
    if n in ("instagram", "facebook"):
        long = exchange(
            client, n, dict(grant_type="fb_exchange_token", fb_exchange_token=token)
        )
        fields = "id,name,access_token"
        if n == "instagram":
            fields += ",instagram_business_account{id,username}"
        params = dict(fields=fields, limit=100)
        for _ in range(20):
            pages = check(
                client.get(
                    GRAPH + "/me/accounts",
                    params=params,
                    headers={"Authorization": "Bearer " + long["access_token"]},
                )
            ).json()
            for p in pages["data"]:
                info = p if n == "facebook" else p.get("instagram_business_account")
                if info and p.get("access_token"):
                    yield (
                        info["id"],
                        info.get("username") or p["name"],
                        {"access_token": p["access_token"]},
                        0,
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
            yield channel["id"], channel["snippet"]["title"], data, expires
    elif n == "linkedin":
        user = get("https://api.linkedin.com/v2/userinfo")
        org = flow["org"]
        yield (
            ("urn:li:organization:" + org if org else "urn:li:person:" + user["sub"]),
            ("Page " + org if org else user.get("name", "LinkedIn member")),
            data,
            expires,
        )
    elif n == "x":
        user = get("https://api.x.com/2/users/me")["data"]
        yield user["id"], "@" + user["username"], data, expires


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
