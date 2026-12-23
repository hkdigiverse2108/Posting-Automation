import hashlib
import secrets


def hp(p, salt=None):
    salt = salt or secrets.token_hex(16)
    return (
        salt
        + "$"
        + hashlib.pbkdf2_hmac("sha256", p.encode(), salt.encode(), 200000).hex()
    )
