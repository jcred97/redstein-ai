import asyncio
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from app.ai.openai_client import OpenAIError, is_supported_chat_model
from app.ai.openai_images import generate_image
from app.api.ask import wait_for_disconnect
from app.api.codex_api import desktop_only
from app.api.desktop_chats import decode_reply_image
from app.api.providers import read_openai_key
from app.db import conversation_repository as chats
from app.db.project_repository import Workspace

router = APIRouter(prefix="/api/desktop/chats", dependencies=[Depends(desktop_only)])


class ImageRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    prompt: str = Field(max_length=32000)
    model: str = Field(max_length=120)
    previous_turn_id: UUID | None = Field(default=None, alias="previousTurnId")


def verify_api_chat(chat_id: UUID, previous_turn_id: UUID | None):
    try:
        route = chats.chat_route(chat_id)
        if route["localOnly"] or route.get("provider") in ("ollama", "llama.cpp"):
            raise HTTPException(409, "This chat cannot send image requests to OpenAI.")
        if route["exists"] != bool(previous_turn_id):
            raise chats.TurnConflict()
        if previous_turn_id:
            chat = chats.load_chat(chat_id)
            turns = chat["exchanges"]
            if (chat["provider"] != "openai" or chat["connection"] != "openai-api"
                    or chat["mode"] != "chat" or chat["localOnly"] or chat.get("accountKey")
                    or not turns or turns[-1]["id"] != str(previous_turn_id)
                    or turns[-1]["connection"] != "openai-api" or not turns[-1]["reply"].strip()):
                raise chats.TurnConflict()
    except (chats.ChatNotFound, chats.TurnConflict):
        raise HTTPException(409, "Reopen the OpenAI API chat before requesting an image.") from None


@router.post("/{chat_id}/generate-image")
async def create_image(chat_id: UUID, body: ImageRequest, request: Request, response: Response,
                       workspace: Workspace = "chat"):
    if workspace != "chat":
        raise HTTPException(404, "This chat could not be found.")
    prompt = body.prompt.strip()
    if prompt.lower().startswith("/image "):
        prompt = prompt[7:].strip()
    if not prompt or not is_supported_chat_model(body.model):
        raise HTTPException(400, "Enter an image prompt and choose a supported OpenAI API chat model.")
    verify_api_chat(chat_id, body.previous_turn_id)
    key = read_openai_key()
    generation = asyncio.create_task(generate_image(key, prompt))
    disconnected = asyncio.create_task(wait_for_disconnect(request))
    try:
        done, _ = await asyncio.wait((generation, disconnected), return_when=asyncio.FIRST_COMPLETED)
        if disconnected in done:
            raise HTTPException(499, "The client disconnected.")
        image = await generation
    except OpenAIError as error:
        raise HTTPException(error.status, str(error)) from None
    finally:
        generation.cancel()
        disconnected.cancel()
        await asyncio.gather(generation, disconnected, return_exceptions=True)

    verify_api_chat(chat_id, body.previous_turn_id)
    if key != read_openai_key():
        raise HTTPException(409, "The OpenAI API connection changed during image generation.")
    try:
        decode_reply_image(image, openai=True)
    except HTTPException:
        raise HTTPException(502, "OpenAI returned an invalid image.") from None
    response.headers["Cache-Control"] = "no-store"
    return {"image": image, "reply": "Created an image with OpenAI."}
