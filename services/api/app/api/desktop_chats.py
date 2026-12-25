import base64
import zlib
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Path, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.ai.attachments import Attachment, validate_attachments
from app.ai.chat_context import ContextLimitExceeded, history_budget
from app.ai.openai_client import generate_chat_title, is_supported_chat_model
from app.api.providers import read_openai_key
from app.db import conversation_repository as conversations
from app.db.project_repository import ProjectNotFound, Workspace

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
    reply_image: str | None = Field(default=None, alias="replyImage")
    reply_image_ref: str | None = Field(default=None, alias="replyImageRef")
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


LibraryModel = Annotated[str, Field(pattern=r"^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$")]
LibraryConnection = Literal["llama-cpp", "llama-cpp-uncensored"]


class LlamaCppTurn(TurnData):
    model_config = ConfigDict(extra="forbid")

    mode: Literal["chat"] = "chat"
    provider: Literal["llama.cpp"] = "llama.cpp"
    connection: LibraryConnection
    model: LibraryModel
    account_key: None = Field(default=None, alias="accountKey")
    effort: None = None
    attachments: None = None


def decode_reply_image_ref(encoded: str) -> bytes:
    limit = 32 * 1024
    invalid = HTTPException(400, "Invalid local image reference.")
    if len(encoded) > 4 * ((limit + 2) // 3):
        raise invalid
    try:
        data = base64.b64decode(encoded, validate=True)
    except ValueError:
        raise invalid from None
    if not 32 <= len(data) <= limit or data.startswith(b"\x89PNG\r\n\x1a\n"):
        raise invalid
    return data


def decode_reply_image(encoded: str, *, openai: bool = False) -> bytes:
    limit = 6 * 1024 * 1024
    status = 422 if openai else 400
    if len(encoded) > 4 * ((limit + 2) // 3):
        raise HTTPException(status, "Reply images must be at most 6 MiB.")
    try:
        data = base64.b64decode(encoded, validate=True)
    except ValueError:
        raise HTTPException(status, "Invalid reply image encoding.") from None
    dimensions = "1024 × 1024" if openai else "512 × 512 or 1024 × 1024"
    invalid = HTTPException(status, f"Expected a {dimensions} RGB or RGBA PNG reply image.")
    side = int.from_bytes(data[16:20], "big")
    if side == 512 and not openai:
        if len(data) > 2 * 1024 * 1024:
            raise HTTPException(status, "512 × 512 reply images must be at most 2 MiB.")
    elif side != 1024:
        raise invalid
    header = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR" + side.to_bytes(4, "big") * 2 + b"\x08"
    if (len(data) > limit or len(data) < 45 or not data.startswith(header)
            or data[25] not in (2, 6) or data[26:29] != bytes(3)
            or not data.endswith(b"\x00\x00\x00\x00IEND\xaeB\x60\x82")):
        raise invalid
    compressed = bytearray()
    offset = 8
    while offset < len(data) - 12:
        size = int.from_bytes(data[offset:offset + 4], "big")
        kind = data[offset + 4:offset + 8]
        end = offset + 8 + size
        if end + 4 > len(data) - 12 or zlib.crc32(data[offset + 4:end]) != int.from_bytes(data[end:end + 4], "big"):
            raise invalid
        if kind == b"IDAT":
            compressed.extend(data[offset + 8:end])
        elif kind == b"IEND" or (kind == b"IHDR" and offset != 8):
            raise invalid
        offset = end + 4
    stride = 1 + side * (3 if data[25] == 2 else 4)
    decoder = zlib.decompressobj()
    try:
        pixels = decoder.decompress(compressed, stride * side + 1)
    except zlib.error:
        raise invalid from None
    if not decoder.eof or decoder.unused_data or len(pixels) != stride * side or max(pixels[::stride]) > 4:
        raise invalid
    return data


class ChatGPTBinding(BaseModel):
    account_key: UUID = Field(alias="accountKey")
    previous_turn_id: UUID = Field(alias="previousTurnId")


class LocalOnlyRequest(BaseModel):
    project_id: UUID | None = Field(default=None, alias="projectId")
    connection: Literal["llama-cpp-uncensored"] | None = None
    previous_turn_id: UUID | None = Field(default=None, alias="previousTurnId")
    account_key: UUID | None = Field(default=None, alias="accountKey")


class TitleRequest(BaseModel):
    turn_id: UUID


class BranchRequest(FileRequest):
    question: str
    model: str


class MoveToCoding(BaseModel):
    model_config = ConfigDict(extra="forbid")

    project_id: UUID = Field(alias="projectId")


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
def list_chats(workspace: Workspace = "chat"):
    return {"chats": conversations.list_chats(workspace=workspace)}


@router.get("/{chat_id}")
def open_chat(chat_id: UUID, workspace: Workspace = "chat"):
    try:
        return conversations.load_chat(chat_id, workspace=workspace)
    except (conversations.ChatNotFound, ProjectNotFound) as error:
        raise HTTPException(404, str(error)) from None


@router.get("/{chat_id}/route")
def chat_route(chat_id: UUID, workspace: Workspace = "chat", project_id: UUID | None = None):
    try:
        return conversations.chat_route(chat_id, workspace=workspace, project_id=project_id)
    except conversations.TurnConflict as error:
        raise HTTPException(409, str(error)) from None
    except (conversations.ChatNotFound, ProjectNotFound) as error:
        raise HTTPException(404, str(error)) from None


@router.put("/{chat_id}/local-only")
def lock_local(chat_id: UUID, request: LocalOnlyRequest, workspace: Workspace = "chat"):
    try:
        conversations.lock_local(
            chat_id, request.previous_turn_id, request.account_key, workspace=workspace,
            project_id=request.project_id, chat_connection=request.connection,
        )
        return {"localOnly": True}
    except (conversations.ChatNotFound, ProjectNotFound) as error:
        raise HTTPException(404, str(error)) from None
    except conversations.ChatDeleted as error:
        raise HTTPException(410, str(error)) from None
    except conversations.TurnConflict as error:
        raise HTTPException(409, str(error)) from None


@router.get("/{chat_id}/turns/{turn_id}/image")
def reply_image(chat_id: UUID, turn_id: UUID, response: Response, workspace: Workspace = "chat"):
    image = conversations.reply_image(chat_id, turn_id) if workspace == "chat" else None
    if image is None:
        raise HTTPException(404, "This reply image could not be found.")
    response.headers["Cache-Control"] = "no-store"
    return image


@router.get("/{chat_id}/turns/{turn_id}/images/{position}")
def turn_image(
    chat_id: UUID, turn_id: UUID, response: Response, position: int = Path(ge=0, le=3),
    workspace: Workspace = "chat",
):
    image = conversations.turn_image(chat_id, turn_id, position, workspace=workspace)
    if image is None:
        raise HTTPException(404, "This image could not be found.")
    response.headers["Cache-Control"] = "no-store"
    return image


@router.patch("/{chat_id}")
def update_chat(chat_id: UUID, changes: ChatUpdate, workspace: Workspace = "chat"):
    if not changes.model_fields_set:
        raise HTTPException(400, "Choose a change to make.")
    try:
        return conversations.update_chat(
            chat_id, workspace=workspace, **changes.model_dump(exclude_unset=True)
        )
    except conversations.TurnConflict as error:
        raise HTTPException(409, str(error)) from None
    except (conversations.ChatNotFound, ProjectNotFound) as error:
        raise HTTPException(404, str(error)) from None


@router.post("/{chat_id}/move-to-coding")
def move_to_coding(chat_id: UUID, request: MoveToCoding, workspace: Literal["chat"] = "chat"):
    try:
        return conversations.move_to_coding(chat_id, request.project_id)
    except (conversations.ChatNotFound, ProjectNotFound) as error:
        raise HTTPException(404, str(error)) from None
    except conversations.TurnConflict as error:
        raise HTTPException(409, str(error)) from None


@router.delete("/{chat_id}")
def delete_chat(chat_id: UUID, workspace: Workspace = "chat"):
    try:
        conversations.delete_chat(chat_id, workspace=workspace)
    except conversations.ChatNotFound as error:
        raise HTTPException(404, str(error)) from None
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
def bind_chatgpt(chat_id: UUID, binding: ChatGPTBinding, workspace: Workspace = "chat"):
    try:
        conversations.bind_chatgpt(
            chat_id, binding.account_key, binding.previous_turn_id, workspace=workspace,
        )
        return {"accountKey": str(binding.account_key)}
    except conversations.ChatNotFound as error:
        raise HTTPException(404, str(error)) from None
    except conversations.TurnConflict as error:
        raise HTTPException(409, str(error)) from None


@router.put("/{chat_id}/turns/{turn_id}")
def save_turn(chat_id: UUID, turn_id: UUID, turn: DesktopTurn, workspace: Workspace = "chat"):
    if turn.connection != "openai-api":
        raise HTTPException(400, "Use the ChatGPT save route for ChatGPT replies.")
    if turn.mode == "codex":
        raise HTTPException(409, "Use the Codex API save route for Codex replies.")
    return _save_turn(chat_id, turn_id, turn, workspace=workspace)


@router.put("/{chat_id}/turns/{turn_id}/codex-api")
def save_codex_api_turn(chat_id: UUID, turn_id: UUID, turn: DesktopTurn, workspace: Literal["coding"]):
    if turn.connection != "openai-api" or turn.mode != "codex" or turn.account_key is not None:
        raise HTTPException(400, "Choose the Codex API connection without a ChatGPT account.")
    return _save_turn(chat_id, turn_id, turn, workspace=workspace)


@router.put("/{chat_id}/turns/{turn_id}/chatgpt")
def save_chatgpt_turn(
    chat_id: UUID, turn_id: UUID, turn: DesktopTurn,
    workspace: Workspace = "chat",
):
    if turn.connection != "chatgpt" or turn.account_key is None:
        raise HTTPException(400, "Choose a ChatGPT account.")
    return _save_turn(chat_id, turn_id, turn, workspace=workspace)


@router.put("/{chat_id}/turns/{turn_id}/llama-cpp")
def save_llama_cpp_turn(chat_id: UUID, turn_id: UUID, turn: LlamaCppTurn, workspace: Workspace = "chat"):
    return _save_turn(chat_id, turn_id, turn, workspace=workspace)


def _save_turn(
    chat_id: UUID, turn_id: UUID, turn: DesktopTurn | LlamaCppTurn,
    workspace: Workspace = "chat",
):
    question = question_to_save(turn.question, turn.reply)
    image = None
    image_ref = None
    if turn.reply_image_ref is not None:
        if workspace != "chat" or not isinstance(turn, LlamaCppTurn) or turn.reply_image is not None:
            raise HTTPException(409, "Image references require a local Ask Redstein reply without an embedded image.")
        image_ref = decode_reply_image_ref(turn.reply_image_ref)
    elif turn.reply_image is not None:
        if workspace != "chat" or turn.mode != "chat" or turn.connection == "chatgpt":
            raise HTTPException(409, "Reply images require an Ask Redstein API or local chat.")
        image = decode_reply_image(turn.reply_image, openai=turn.connection == "openai-api")
    try:
        return conversations.save_turn(
            chat_id, turn_id, question, turn.reply, turn.model, turn.files(), turn.project_id,
            workspace=workspace, reply_image=image, reply_image_ref=image_ref,
            provider=turn.provider, chat_connection=turn.connection, mode=turn.mode, effort=turn.effort,
            account_key=turn.account_key, previous_turn_id=turn.previous_turn_id,
            codex_thread_id=turn.codex_thread_id, previous_codex_thread_id=turn.previous_codex_thread_id,
        )
    except ContextLimitExceeded as error:
        raise HTTPException(400, str(error)) from None
    except (conversations.ChatNotFound, ProjectNotFound) as error:
        raise HTTPException(404, str(error)) from None
    except conversations.ChatDeleted as error:
        raise HTTPException(410, str(error)) from None
    except conversations.TurnConflict as error:
        raise HTTPException(409, str(error)) from None


@router.post("/{chat_id}/turns/{turn_id}/branch")
def branch_chat(
    chat_id: UUID, turn_id: UUID, request: BranchRequest,
    workspace: Workspace = "chat",
):
    question = question_to_save(request.question)
    if not is_supported_chat_model(request.model):
        raise HTTPException(400, "Choose a supported chat model.")
    try:
        return conversations.branch_chat(
            chat_id, turn_id, question, request.model, request.files(), workspace=workspace,
        )
    except ContextLimitExceeded as error:
        raise HTTPException(400, str(error)) from None
    except conversations.ChatNotFound as error:
        raise HTTPException(404, str(error)) from None


@router.post("/{chat_id}/title")
def title_chat(chat_id: UUID, request: TitleRequest, workspace: Workspace = "chat"):
    try:
        fallback, messages = conversations.claim_title(
            chat_id, request.turn_id, workspace=workspace,
        )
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
        title = conversations.update_title(chat_id, title, workspace=workspace)
    return {"title": title or fallback}
