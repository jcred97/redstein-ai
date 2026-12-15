from uuid import UUID

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.ai.openai_client import generate_chat_title, is_supported_chat_model
from app.api.providers import read_openai_key
from app.db import conversation_repository as conversations

router = APIRouter(prefix="/api/desktop/chats", tags=["desktop chats"])


class DesktopTurn(BaseModel):
    question: str
    reply: str
    model: str | None = None


class TitleRequest(BaseModel):
    turn_id: UUID


class BranchRequest(BaseModel):
    question: str
    model: str


@router.get("")
def list_chats():
    return {"chats": conversations.list_chats()}


@router.get("/{chat_id}")
def open_chat(chat_id: UUID):
    try:
        return {"exchanges": conversations.open_chat(chat_id)}
    except conversations.ChatNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.delete("/{chat_id}")
def delete_chat(chat_id: UUID):
    conversations.delete_chat(chat_id)
    return {"deleted": True}


@router.put("/{chat_id}/turns/{turn_id}")
def save_turn(chat_id: UUID, turn_id: UUID, turn: DesktopTurn):
    question = turn.question.strip()
    if not question:
        raise HTTPException(400, "Enter a message to save.")

    try:
        return conversations.save_turn(chat_id, turn_id, question, turn.reply, turn.model)
    except conversations.ChatDeleted as error:
        raise HTTPException(410, str(error)) from None
    except conversations.TurnConflict as error:
        raise HTTPException(409, str(error)) from None


@router.post("/{chat_id}/turns/{turn_id}/branch")
def branch_chat(chat_id: UUID, turn_id: UUID, request: BranchRequest):
    question = request.question.strip()
    if not question:
        raise HTTPException(400, "Enter a message to save.")
    if not is_supported_chat_model(request.model):
        raise HTTPException(400, "Choose a supported chat model.")
    try:
        return conversations.branch_chat(chat_id, turn_id, question, request.model)
    except conversations.ChatNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.post("/{chat_id}/title")
def title_chat(chat_id: UUID, request: TitleRequest):
    try:
        fallback, messages = conversations.claim_title(chat_id, request.turn_id)
    except conversations.ChatNotFound as error:
        raise HTTPException(404, str(error)) from None
    if not messages:
        return {"title": fallback}
    try:
        key = read_openai_key()
    except HTTPException:
        return {"title": fallback}
    title = generate_chat_title(key, messages["user"], messages["assistant"])
    if title:
        conversations.update_title(chat_id, title)
    return {"title": title or fallback}
