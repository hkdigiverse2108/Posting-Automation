"""Check the local configuration without making network calls or sending posts."""

import shutil
import sqlite3
import sys
from pathlib import Path

from app.core.config import ADMIN_EMAIL, ADMIN_PASSWORD, DB_PATH, LIVE, NETWORKS
from app.social.oauth import CALLBACK, keys


def main():
    problems = []
    print("Delivery mode", "LIVE" if LIVE else "Sandbox")
    print("OAuth redirect", CALLBACK)
    print("SQLite", sqlite3.sqlite_version)
    if sqlite3.sqlite_version_info < (3, 35):
        problems.append("Use SQLite 3.35 or newer.")
    if not Path(DB_PATH).exists() and (
        "@" not in ADMIN_EMAIL or len(ADMIN_PASSWORD) < 12
    ):
        problems.append(
            "A fresh database needs the owner email and password. Run configure.py."
        )
    for program in ("ffmpeg", "ffprobe"):
        if not shutil.which(program):
            problems.append(f"Install {program} for video uploads.")
    ready = 0
    for name in NETWORKS:
        pair = keys(name)
        available = all(pair)
        ready += available
        print(
            name,
            "credentials present"
            if available
            else "credentials incomplete"
            if any(pair)
            else "no credentials",
        )
        if any(pair) and not available:
            problems.append(f"Complete the credential pair for {name}.")
    if LIVE and not ready:
        problems.append(
            "Live mode requires at least one configured platform to connect an account."
        )
    for message in problems:
        print("-", message)
    print("This check does not contact the providers or verify app approval.")
    return int(bool(problems))


if __name__ == "__main__":
    sys.exit(main())
