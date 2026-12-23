from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.ai.llama_client import LocalChatUnavailable, ask_llama
from app.db.conversation_store import (
    get_default_conversation_id,
    list_recent_messages,
    save_message,
)
from app.db.session import get_connection

router = APIRouter(prefix="/api", tags=["chat"])


class ChatMessage(BaseModel):
    role: str
    content: str


class ChatRequest(BaseModel):
    message: str
    # Use a new empty list per request when the frontend does not send history.
    history: list[ChatMessage] = Field(default_factory=list)


@router.post("/chat")
async def chat(request: ChatRequest):
    with get_connection() as connection:
        conversation_id = get_default_conversation_id(connection)

        # Keep prompt context small by sending only the newest saved memories.
        rows = connection.execute(
            """
            SELECT title, content
            FROM memories
            ORDER BY created_at DESC
            LIMIT 10
            """
        ).fetchall()

    memories = [dict(row) for row in rows]

    history = [
        {"role": message.role, "content": message.content}
        for message in request.history
        if message.role in {"user", "assistant"} and message.content.strip()
    ]

    # If the browser has no history, fall back to the persisted local conversation.
    if not history:
        with get_connection() as connection:
            history = list_recent_messages(connection, conversation_id)

    try:
        reply = await ask_llama(message=request.message, memories=memories, history=history)
    except LocalChatUnavailable as error:
        raise HTTPException(503, str(error)) from None

    with get_connection() as connection:
        save_message(connection, conversation_id, "user", request.message)
        save_message(connection, conversation_id, "assistant", reply)

    return {"reply": reply}
