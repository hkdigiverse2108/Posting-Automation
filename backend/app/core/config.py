from os import getenv as env
from pathlib import Path
from urllib.parse import urlsplit

from cryptography.fernet import Fernet
from dotenv import load_dotenv

BASE = Path(__file__).resolve().parents[2]
load_dotenv(BASE / ".env", interpolate=False)
SECRET = env("JWT_SECRET", "")
if len(SECRET) < 32 or not env("TOKEN_KEY"):
    raise RuntimeError("Run python configure.py in backend first")
VAULT = Fernet(env("TOKEN_KEY").encode())
ADMIN_EMAIL = env("ADMIN_EMAIL", "").strip().lower()
ADMIN_PASSWORD = env("ADMIN_PASSWORD", "")
SITE = env("SITE_URL", "http://localhost:5173").rstrip("/")
origin = urlsplit(SITE)
if (
    origin.scheme not in ("http", "https")
    or not origin.hostname
    or origin.username
    or origin.path
    or origin.query
    or origin.fragment
):
    raise RuntimeError(
        "SITE_URL must contain only the scheme, hostname and optional port."
    )
if env("LIVE_PUBLISH", "false").lower() not in ("true", "false"):
    raise RuntimeError("Set LIVE_PUBLISH to true or false.")
LIVE = env("LIVE_PUBLISH", "false").lower() == "true"
if LIVE and not SITE.startswith(("https://", "http://localhost")):
    raise RuntimeError("Live mode requires a public HTTPS SITE_URL")
DATA = (BASE / env("DATA_DIR", "./data")).resolve()
DATA.mkdir(exist_ok=True, parents=True)
DB_PATH = (
    str((BASE / env("DB_PATH")).resolve())
    if env("DB_PATH")
    else str(DATA / "planner.db")
)
MEDIA = DATA / "media"
MEDIA.mkdir(exist_ok=True)
MODULES = {"dashboard", "calendar", "publish", "media", "hrms", "logs", "tasks", "profile"}
NETWORKS = ("instagram", "facebook", "linkedin", "youtube", "x", "pinterest")
MAX_MB = int(env("MAX_MB", "950"))
POLL = max(1, int(env("POLL_SECONDS", "5")))
if MAX_MB < 1:
    raise RuntimeError("MAX_MB must be positive")
GRAPH = "https://graph.facebook.com/" + env("META_VERSION", "v27.0")
LI_VERSION = env("LINKEDIN_VERSION", "202611")
