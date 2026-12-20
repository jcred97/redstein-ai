import asyncio
import json
from contextlib import aclosing
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app.ai.attachments import Attachment, validate_attachments
from app.ai.chat_context import plan_history
from app.ai.openai_client import OPENAI_MODEL, OpenAIError, is_supported_chat_model, reasoning_efforts, speed_tiers
from app.api.providers import read_openai_key
from app.db import conversation_repository as conversations
from app.db.project_repository import Workspace
from app.services import chat_service

router = APIRouter(prefix="/api", tags=["ask"])
STREAM_TYPE = "application/x-ndjson"


class AskRequest(BaseModel):
    question: str
    workspace: Workspace = "chat"
    model: str = OPENAI_MODEL
    reasoning_effort: str | None = None
    speed: str | None = None
    chat_id: UUID | None = None
    turn_id: UUID | None = None
    account_key: UUID | None = None


def active_history(body: AskRequest, question: str) -> list[dict[str, str]]:
    if body.chat_id is None and body.turn_id is None:
        return []
    if body.chat_id is None or body.turn_id is None:
        raise HTTPException(400, "Send both the chat ID and the turn ID.")

    try:
        return conversations.active_history(body.chat_id, body.turn_id, question, body.model, body.account_key)
    except conversations.ChatNotFound as error:
        raise HTTPException(404, str(error)) from None
    except conversations.TurnConflict as error:
        raise HTTPException(409, str(error)) from None


async def stream_chat(events):
    try:
        async with aclosing(events):
            async for event in events:
                yield json.dumps(event) + "\n"
    except (OpenAIError, ValueError) as error:
        yield json.dumps({"error": str(error)}) + "\n"


async def standard_reply(events):
    async for event in events:
        if event.get("done"):
            return {"reply": event["reply"]}
    raise HTTPException(502, "The reply ended early. Try again.")


async def wait_for_disconnect(request: Request):
    while True:
        event = await request.receive()
        if event["type"] == "http.disconnect":
            return


async def reply_until_disconnect(request: Request, events):
    outgoing = asyncio.create_task(standard_reply(events))
    disconnected = asyncio.create_task(wait_for_disconnect(request))
    try:
        done, _ = await asyncio.wait((outgoing, disconnected), return_when=asyncio.FIRST_COMPLETED)
        if disconnected in done:
            await disconnected
            raise HTTPException(499, "The client disconnected.")
        return await outgoing
    finally:
        outgoing.cancel()
        disconnected.cancel()
        await asyncio.gather(outgoing, disconnected, return_exceptions=True)


@router.post("/ask")
async def ask_redstein(body: AskRequest, request: Request, workspace: Workspace = "chat"):
    if workspace != "chat" or body.workspace != "chat":
        raise HTTPException(404, "This chat could not be found.")
    question = body.question.strip()
    if not question:
        raise HTTPException(400, "Enter a message for Redstein.")
    if not is_supported_chat_model(body.model):
        raise HTTPException(400, "Choose a supported chat model.")
    if body.reasoning_effort is not None and body.reasoning_effort not in reasoning_efforts(body.model):
        raise HTTPException(400, "Choose a reasoning level supported by this model.")
    if body.speed is not None and body.speed not in speed_tiers(body.model):
        raise HTTPException(400, "Choose a speed supported by this model.")

    history = active_history(body, question)
    try:
        plan = plan_history(history, question)
    except ValueError as error:
        raise HTTPException(400, str(error)) from None
    attachments = []
    if body.chat_id and body.turn_id:
        files = conversations.turn_attachments(body.chat_id, body.turn_id)
        try:
            attachments = [Attachment.model_validate(file) for file in files]
            validate_attachments(attachments)
        except ValueError:
            raise HTTPException(400, "Could not read the saved attachments.") from None
    key = read_openai_key()
    stream = STREAM_TYPE in request.headers.get("accept", "")
    events = chat_service.reply_events(
        body.chat_id, plan, question, key, body.model, body.reasoning_effort, stream=stream,
        attachments=attachments, speed=body.speed,
    )
    if stream:
        return StreamingResponse(stream_chat(events), media_type=STREAM_TYPE)
    try:
        async with aclosing(events):
            return await reply_until_disconnect(request, events)
    except OpenAIError as error:
        raise HTTPException(error.status, str(error)) from None
    except ValueError as error:
        raise HTTPException(502, str(error)) from None
