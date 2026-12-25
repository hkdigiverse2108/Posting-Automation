import json
import time

from app.core.config import VAULT


def now():
    return int(time.time())


def seal(data):
    return VAULT.encrypt(json.dumps(data).encode()).decode()


def unseal(s):
    return json.loads(VAULT.decrypt(s.encode()))


class ProviderError(Exception):
    pass


def check(r):
    if not r.is_success:
        detail = ""
        try:
            body = r.json()
            err = body.get("error") if isinstance(body, dict) else None
            if isinstance(err, dict) and err.get("message"):
                detail = f" ({err['message']})"
            elif isinstance(body, dict) and body.get("error_description"):
                detail = f" ({body['error_description']})"
        except Exception:
            pass
        if r.status_code in (401, 403):
            reason = "Reconnect the account and check approved permissions."
        elif r.status_code == 429:
            reason = "Provider rate limit. Wait before trying again."
        else:
            reason = "Check media specs, account access and provider limits."
        raise ProviderError(f"Provider HTTP {r.status_code}. {reason}{detail}")
    return r
