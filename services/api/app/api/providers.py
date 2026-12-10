import os
from contextlib import closing

import httpx
from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, SecretStr

from app.ai.openai_client import OPENAI_MODEL, is_supported_chat_model, reasoning_efforts
from app.db.session import get_connection

router = APIRouter(prefix="/api/providers/openai", tags=["providers"])


class OpenAIKey(BaseModel):
    api_key: SecretStr


def provider_cipher():
    try:
        return Fernet(os.environ["PROVIDER_ENCRYPTION_KEY"])
    except (KeyError, ValueError):
        raise HTTPException(503, "Configure the local encryption secret and restart FastAPI.") from None


def read_openai_key():
    with closing(get_connection()) as connection:
        row = connection.execute(
            "SELECT encrypted_key FROM provider_credentials WHERE provider = 'openai'"
        ).fetchone()
    if row is None:
        raise HTTPException(409, "Connect OpenAI in Settings before sending a message.")
    try:
        return provider_cipher().decrypt(row["encrypted_key"]).decode()
    except InvalidToken:
        raise HTTPException(503, "Could not unlock the saved key. Reconnect OpenAI in Settings.") from None


@router.get("")
def get_openai_status():
    with get_connection() as connection:
        row = connection.execute(
            "SELECT key_suffix FROM provider_credentials WHERE provider = 'openai'"
        ).fetchone()
    return {"key_suffix": row["key_suffix"] if row else None}


@router.delete("")
def disconnect_openai():
    with get_connection() as connection:
        connection.execute("DELETE FROM provider_credentials WHERE provider = 'openai'")
    return {"key_suffix": None}


async def fetch_openai_models(key: str) -> httpx.Response:
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            result = await client.get(
                "https://api.openai.com/v1/models", headers={"Authorization": f"Bearer {key}"}
            )
    except httpx.RequestError:
        raise HTTPException(502, "Could not reach OpenAI. Try again.") from None
    if result.status_code in (401, 403):
        raise HTTPException(400, "OpenAI denied access. Check the key and its model-list permission.")
    if result.status_code == 429:
        raise HTTPException(429, "OpenAI rate-limited the model list. Try again later.")
    if result.status_code != 200:
        raise HTTPException(502, "OpenAI could not list models. Try again.")
    return result


def model_sort_key(model: str):
    version = model.split("-")[1]
    major, _, minor = version.partition(".")
    return int(major), int(minor or 0), model


@router.get("/models")
async def list_openai_models():
    result = await fetch_openai_models(read_openai_key())
    try:
        data = result.json()["data"]
        if not isinstance(data, list):
            raise ValueError
        models = {item["id"] for item in data if is_supported_chat_model(item["id"])}
    except (KeyError, TypeError, ValueError):
        raise HTTPException(502, "OpenAI returned an unreadable model list. Try again.") from None
    ordered = sorted(models, key=model_sort_key, reverse=True)
    return {
        "models": ordered,
        "default_model": OPENAI_MODEL,
        "reasoning_efforts": {model: reasoning_efforts(model) for model in ordered},
    }


@router.put("")
async def test_and_save_openai(request: OpenAIKey):
    key = request.api_key.get_secret_value().strip()
    if not (4 < len(key) <= 1024 and key.isascii() and key.isprintable() and " " not in key):
        raise HTTPException(400, "Enter a valid OpenAI API key.")

    cipher = provider_cipher()
    await fetch_openai_models(key)

    with get_connection() as connection:
        connection.execute(
            """
            INSERT INTO provider_credentials (provider, encrypted_key, key_suffix)
            VALUES ('openai', ?, ?)
            ON CONFLICT(provider) DO UPDATE SET encrypted_key = excluded.encrypted_key,
                key_suffix = excluded.key_suffix, updated_at = CURRENT_TIMESTAMP
            """,
            (cipher.encrypt(key.encode()), key[-4:]),
        )
    return {"key_suffix": key[-4:]}
