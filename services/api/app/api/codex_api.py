from dataclasses import dataclass
from hashlib import sha256
import json
from secrets import token_urlsafe
from time import monotonic
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field

from app.ai.openai_client import (
    RESPONSES_URL, OpenAIError, SpeedRejected, check_response, is_supported_chat_model, reasoning_efforts, speed_tiers,
)
from app.api.providers import available_models, read_openai_key
from app.db import conversation_repository as chats
from app.db.project_repository import ProjectNotFound


async def desktop_only(request: Request):
    if request.url.hostname != "127.0.0.1" or "origin" in request.headers:
        raise HTTPException(403, "Desktop requests only.")


router = APIRouter(prefix="/api/desktop/codex-api", dependencies=[Depends(desktop_only)])


class Turn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    chat_id: UUID = Field(alias="chatId")
    project_id: UUID = Field(alias="projectId")
    previous_turn_id: UUID | None = Field(default=None, alias="previousTurnId")
    model: str = Field(max_length=120)
    effort: str | None = None
    speed: str | None = None


@dataclass
class Grant:
    turn: Turn
    key_digest: bytes
    expires: float


@dataclass
class RejectedSpeedReceipt:
    expires: float


def verify_chat(turn: Turn):
    try:
        route = chats.chat_route(turn.chat_id, workspace="coding", project_id=turn.project_id)
        if route["localOnly"] or route["exists"] != bool(turn.previous_turn_id):
            raise chats.TurnConflict()
        if turn.previous_turn_id:
            saved = chats.load_chat(turn.chat_id, workspace="coding")
            history = saved["exchanges"]
            if (saved["connection"] != "openai-api" or saved["mode"] != "codex" or saved["localOnly"]
                    or saved["projectId"] != str(turn.project_id)
                    or not history or saved["model"] != history[-1]["model"]
                    or history[-1]["id"] != str(turn.previous_turn_id)):
                raise chats.TurnConflict()
    except (chats.ChatNotFound, chats.TurnConflict, ProjectNotFound):
        raise HTTPException(409, "Reopen the Coding conversation before sending.") from None


def grants(request: Request) -> dict[str, Grant | RejectedSpeedReceipt]:
    if not hasattr(request.app.state, "codex_grants"):
        request.app.state.codex_grants = {}
    pending = request.app.state.codex_grants
    for token, grant in list(pending.items()):
        if grant.expires <= monotonic():
            del pending[token]
    return pending


@router.post("/turns")
async def authorize(turn: Turn, request: Request, response: Response):
    verify_chat(turn)
    if turn.effort is not None and turn.effort not in reasoning_efforts(turn.model):
        raise HTTPException(400, "Choose a supported intelligence level.")
    if turn.speed is not None and turn.speed not in speed_tiers(turn.model):
        raise HTTPException(400, "Choose a speed supported by this model.")
    key = read_openai_key()
    if not is_supported_chat_model(turn.model) or turn.model not in await available_models(key):
        raise HTTPException(409, "Select an available OpenAI API model.")
    pending = grants(request)
    if len(pending) >= 16:
        raise HTTPException(429, "Too many pending Coding turns.")
    token = token_urlsafe(32)
    pending[token] = Grant(turn, sha256(key.encode()).digest(), monotonic() + 120)
    response.headers["Cache-Control"] = "no-store"
    return {"token": token}


def bearer_token(request: Request):
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    return token if scheme.lower() == "bearer" else ""


@router.delete("/turns")
async def cancel(request: Request):
    entry = grants(request).pop(bearer_token(request), None)
    if isinstance(entry, RejectedSpeedReceipt):
        return {"cancelled": True, "speedRejected": True}
    return {"cancelled": True}


async def text_payload(request: Request, model: str):
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > 2_000_000:
            raise HTTPException(413, "Codex input is too large.")
        body.extend(chunk)
    try:
        data = json.loads(body)
    except (ValueError, RecursionError):
        raise HTTPException(400, "Invalid Codex request.") from None
    if not isinstance(data, dict) or data.get("model") != model or data.get("stream") is not True:
        raise HTTPException(400, "Invalid Codex model or stream.")
    messages = data.get("input")
    if not isinstance(messages, list) or not messages:
        raise HTTPException(400, "Expected Codex messages.")
    for message in messages:
        if (not isinstance(message, dict) or message.get("type") != "message"
                or message.get("role") not in ("developer", "system", "user", "assistant")
                or not isinstance(message.get("content"), list)):
            raise HTTPException(400, "Expected a text-only Codex message.")
        for part in message["content"]:
            if (not isinstance(part, dict) or part.get("type") not in ("input_text", "output_text")
                    or not isinstance(part.get("text"), str)):
                raise HTTPException(400, "Codex only accepts text.")
    payload = {"model": model, "input": messages, "stream": True, "store": False}
    if isinstance(data.get("instructions"), str):
        payload["instructions"] = data["instructions"]
    return payload


@router.post("/v1/responses")
async def respond(request: Request):
    token = bearer_token(request)
    pending = grants(request)
    grant = pending.get(token)
    if not isinstance(grant, Grant):
        raise HTTPException(401, "Codex authorization expired.")
    del pending[token]
    payload = await text_payload(request, grant.turn.model)
    payload["service_tier"] = grant.turn.speed or "default"
    if grant.turn.effort is not None:
        payload["reasoning"] = {"effort": grant.turn.effort}
    verify_chat(grant.turn)
    key = read_openai_key()
    if grant.expires <= monotonic() or sha256(key.encode()).digest() != grant.key_digest:
        raise HTTPException(409, "The API connection changed. Try again.")

    async def events():
        try:
            async with httpx.AsyncClient(timeout=115, trust_env=False) as client:
                async with client.stream("POST", RESPONSES_URL, json=payload,
                                         headers={"Authorization": f"Bearer {key}"}) as upstream:
                    if upstream.status_code == 400:
                        await check_response(upstream)
                    if upstream.status_code == 200 and upstream.headers.get("content-type", "").startswith("text/event-stream"):
                        async for chunk in upstream.aiter_bytes():
                            yield chunk
                        return
        except SpeedRejected as error:
            grants(request)[token] = RejectedSpeedReceipt(monotonic() + 120)
            data = json.dumps({"type": "error", "message": str(error)})
            yield f"event: error\ndata: {data}\n\n"
            return
        except (httpx.HTTPError, OpenAIError):
            pass
        yield b'event: error\ndata: {"type":"error","message":"OpenAI API request failed."}\n\n'

    return StreamingResponse(events(), media_type="text/event-stream", headers={"Cache-Control": "no-store"})
