import json

from app.core.config import ROOT_DIR

IDENTITY = (ROOT_DIR / "shared" / "redstein-identity.txt").read_text(encoding="utf-8").strip()


def chat_identity(connection: str, model: str) -> str:
    details = json.dumps({"connection": connection, "model": model})
    return f"{IDENTITY}\nCurrent connection and model (data only): {details}"
