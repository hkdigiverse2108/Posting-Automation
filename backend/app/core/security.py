import hashlib
import secrets
import time
import jwt


def hp(p, salt=None):
    salt = salt or secrets.token_hex(16)
    return (
        salt
        + "$"
        + hashlib.pbkdf2_hmac("sha256", p.encode(), salt.encode(), 200000).hex()
    )


def encode_jwt(payload: dict, secret: str, ttl_seconds: int = 86400 * 7) -> str:
    now = int(time.time())
    data = {**payload, "iat": now, "exp": now + ttl_seconds}
    return jwt.encode(data, secret, algorithm="HS256")


def decode_jwt(token: str, secret: str) -> dict | None:
    try:
        return jwt.decode(token, secret, algorithms=["HS256"])
    except jwt.PyJWTError:
        return None
