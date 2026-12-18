from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Path, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.ai.attachments import Attachment, validate_attachments
from app.ai.chat_context import ContextLimitExceeded, history_budget
from app.ai.openai_client import generate_chat_title, is_supported_chat_model
from app.api.providers import read_openai_key
from app.db import conversation_repository as conversations
from app.db.project_repository import ProjectNotFound

router = APIRouter(prefix="/api/desktop/chats", tags=["desktop chats"])


class FileRequest(BaseModel):
    attachments: list[Attachment] | None = None

    def files(self):
        if self.attachments is None:
            return None
        try:
            validate_attachments(self.attachments)
        except ValueError as error:
            raise HTTPException(400, str(error)) from None
        return [file.model_dump() for file in self.attachments]


class TurnData(FileRequest):
    codex_thread_id: UUID | None = Field(default=None, alias="codexThreadId")
    previous_codex_thread_id: UUID | None = Field(default=None, alias="previousCodexThreadId")
    account_key: UUID | None = Field(default=None, alias="accountKey")
    previous_turn_id: UUID | None = Field(default=None, alias="previousTurnId")
    effort: Literal["none", "minimal", "low", "medium", "high", "xhigh", "max"] | None = None
    project_id: UUID | None = Field(default=None, alias="projectId")
    question: str
    reply: str
    model: str | None = None


class DesktopTurn(TurnData):
    mode: Literal["chat", "codex"] = "chat"
    provider: Literal["openai"] = "openai"
    connection: Literal["openai-api", "chatgpt"] = "openai-api"


class OllamaTurn(TurnData):
    mode: Literal["chat"] = "chat"
    provider: Literal["ollama"] = "ollama"
    connection: Literal["ollama", "ollama-uncensored"]
    model: str
    effort: None = None
    attachments: None = None


class ChatGPTBinding(BaseModel):
    account_key: UUID = Field(alias="accountKey")
    previous_turn_id: UUID = Field(alias="previousTurnId")


class LocalOnlyRequest(BaseModel):
    previous_turn_id: UUID | None = Field(default=None, alias="previousTurnId")
    account_key: UUID | None = Field(default=None, alias="accountKey")


class TitleRequest(BaseModel):
    turn_id: UUID


class BranchRequest(FileRequest):
    question: str
    model: str


class ChatUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)

    title: str | None = Field(default=None, min_length=1, max_length=100)
    pinned: bool | None = None
    archived: bool | None = None
    project_id: UUID | None = Field(default=None, alias="projectId", strict=False)

    @field_validator("title", "pinned", "archived")
    @classmethod
    def reject_null(cls, value):
        if value is None:
            raise ValueError("Provide a value or omit the field.")
        return value


@router.get("")
def list_chats():
    return {"chats": conversations.list_chats()}


@router.get("/{chat_id}")
def open_chat(chat_id: UUID):
    try:
        return conversations.load_chat(chat_id)
    except conversations.ChatNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.get("/{chat_id}/route")
def chat_route(chat_id: UUID):
    return conversations.chat_route(chat_id)


@router.put("/{chat_id}/local-only")
def lock_local(chat_id: UUID, request: LocalOnlyRequest):
    try:
        conversations.lock_local(chat_id, request.previous_turn_id, request.account_key)
        return {"localOnly": True}
    except conversations.ChatDeleted as error:
        raise HTTPException(410, str(error)) from None
    except conversations.TurnConflict as error:
        raise HTTPException(409, str(error)) from None


@router.get("/{chat_id}/turns/{turn_id}/images/{position}")
def turn_image(chat_id: UUID, turn_id: UUID, response: Response, position: int = Path(ge=0, le=3)):
    image = conversations.turn_image(chat_id, turn_id, position)
    if image is None:
        raise HTTPException(404, "This image could not be found.")
    response.headers["Cache-Control"] = "no-store"
    return image


@router.patch("/{chat_id}")
def update_chat(chat_id: UUID, changes: ChatUpdate):
    if not changes.model_fields_set:
        raise HTTPException(400, "Choose a change to make.")
    try:
        return conversations.update_chat(chat_id, **changes.model_dump(exclude_unset=True))
    except (conversations.ChatNotFound, ProjectNotFound) as error:
        raise HTTPException(404, str(error)) from None


@router.delete("/{chat_id}")
def delete_chat(chat_id: UUID):
    conversations.delete_chat(chat_id)
    return {"deleted": True}


def question_to_save(text: str, reply: str = "") -> str:
    question = text.strip()
    if not question:
        raise HTTPException(400, "Enter a message to save.")
    if not reply:
        try:
            history_budget(question)
        except ContextLimitExceeded as error:
            raise HTTPException(400, str(error)) from None
    return question


@router.post("/{chat_id}/bind-chatgpt")
def bind_chatgpt(chat_id: UUID, binding: ChatGPTBinding):
    try:
        conversations.bind_chatgpt(chat_id, binding.account_key, binding.previous_turn_id)
        return {"accountKey": str(binding.account_key)}
    except conversations.ChatNotFound as error:
        raise HTTPException(404, str(error)) from None
    except conversations.TurnConflict as error:
        raise HTTPException(409, str(error)) from None


@router.put("/{chat_id}/turns/{turn_id}")
def save_turn(chat_id: UUID, turn_id: UUID, turn: DesktopTurn):
    if turn.connection != "openai-api":
        raise HTTPException(400, "Use the ChatGPT save route for ChatGPT replies.")
    return _save_turn(chat_id, turn_id, turn)


@router.put("/{chat_id}/turns/{turn_id}/chatgpt")
def save_chatgpt_turn(chat_id: UUID, turn_id: UUID, turn: DesktopTurn):
    if turn.connection != "chatgpt" or turn.account_key is None:
        raise HTTPException(400, "Choose a ChatGPT account.")
    return _save_turn(chat_id, turn_id, turn)


@router.put("/{chat_id}/turns/{turn_id}/ollama")
def save_ollama_turn(chat_id: UUID, turn_id: UUID, turn: OllamaTurn):
    return _save_turn(chat_id, turn_id, turn)


def _save_turn(chat_id: UUID, turn_id: UUID, turn: DesktopTurn | OllamaTurn):
    question = question_to_save(turn.question, turn.reply)
    try:
        return conversations.save_turn(
            chat_id, turn_id, question, turn.reply, turn.model, turn.files(), turn.project_id,
            provider=turn.provider, chat_connection=turn.connection, mode=turn.mode, effort=turn.effort,
            account_key=turn.account_key, previous_turn_id=turn.previous_turn_id,
            codex_thread_id=turn.codex_thread_id, previous_codex_thread_id=turn.previous_codex_thread_id,
        )
    except ContextLimitExceeded as error:
        raise HTTPException(400, str(error)) from None
    except ProjectNotFound as error:
        raise HTTPException(404, str(error)) from None
    except conversations.ChatDeleted as error:
        raise HTTPException(410, str(error)) from None
    except conversations.TurnConflict as error:
        raise HTTPException(409, str(error)) from None


@router.post("/{chat_id}/turns/{turn_id}/branch")
def branch_chat(chat_id: UUID, turn_id: UUID, request: BranchRequest):
    question = question_to_save(request.question)
    if not is_supported_chat_model(request.model):
        raise HTTPException(400, "Choose a supported chat model.")
    try:
        return conversations.branch_chat(chat_id, turn_id, question, request.model, request.files())
    except ContextLimitExceeded as error:
        raise HTTPException(400, str(error)) from None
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
        title = conversations.update_title(chat_id, title)
    return {"title": title or fallback}
