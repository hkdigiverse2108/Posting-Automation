"""One-time configuration. Uses only the Python standard library."""

import base64
import getpass
import os
import re
import secrets
from pathlib import Path

env = Path(__file__).with_name(".env")
content = env.read_text() if env.exists() else env.with_name(".env.example").read_text()


def fill(key, value):
    global content
    if re.search(rf"^{key}=.+$", content, re.M):
        return
    content = re.sub(rf"^{key}=$", lambda _: f"{key}={value}", content, flags=re.M)


if not re.search(r"^ADMIN_EMAIL=.+$", content, re.M):
    email = input("Owner email: ").strip().lower()
    if not re.fullmatch(r"[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]+", email):
        raise SystemExit("Invalid email")
    password = getpass.getpass("Owner password (12+ characters): ")
    if (
        len(password) < 12
        or len(password) > 128
        or any(c in password for c in "'\\$\r\n")
    ):
        raise SystemExit(
            "Use 12–128 characters without single quotes, backslashes or dollar signs."
        )
    if password != getpass.getpass("Repeat password: "):
        raise SystemExit("Passwords differ")
    fill("ADMIN_EMAIL", email)
    fill("ADMIN_PASSWORD", "'" + password + "'")
fill("JWT_SECRET", secrets.token_urlsafe(48))
fill("TOKEN_KEY", base64.urlsafe_b64encode(secrets.token_bytes(32)).decode())
env.write_text(content)
os.chmod(env, 0o600)
print("Configured. Keep backend/.env private and back up the keys.")
