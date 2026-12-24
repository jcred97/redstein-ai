import platform
import sqlite3
import ssl
import sys
from importlib.metadata import version
from pathlib import Path

import fastapi
import httptools
import httpx
import psutil
import uvicorn
import watchfiles
import websockets
import yaml
from cryptography.fernet import Fernet
from dotenv import load_dotenv


if not sys.flags.isolated or platform.python_version() != sys.argv[1]:
    raise RuntimeError("Expected the isolated Redstein Python runtime.")

requirements = Path(__file__).resolve().parents[3] / "services/api/requirements.txt"
data = requirements.read_bytes()
encoding = "utf-16" if data.startswith(b"\xff\xfe") else "utf-8-sig"
for line in data.decode(encoding).splitlines():
    if not line.strip() or line.startswith("#"):
        continue
    package, expected = line.strip().split("==")
    if version(package) != expected:
        raise RuntimeError(f"Update the Python bundle lock for {package}.")

with sqlite3.connect(":memory:") as db:
    db.execute("SELECT 1").fetchone()
Fernet(Fernet.generate_key()).encrypt(b"bundle check")

if "--packaged" in sys.argv:
    from app import desktop_api_watch, desktop_server, main

    if main.health() != {"ok": True, "service": "redstein-api"}:
        raise RuntimeError("Unexpected Redstein API health response.")
