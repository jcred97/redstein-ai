from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.ai.openai_client import generate_chat_title
from app.api.providers import read_openai_key
from app.db.session import get_connection

router = APIRouter(prefix="/api/desktop/chats", tags=["desktop chats"])


class DesktopTurn(BaseModel):
    question: str
    reply: str
    model: str | None = None


class TitleRequest(BaseModel):
    turn_id: UUID


@router.get("")
def list_chats():
    with get_connection() as connection:
        rows = connection.execute(
            """SELECT desktop_id AS id, title FROM conversations
               WHERE desktop_id IS NOT NULL ORDER BY updated_at DESC, id DESC"""
        ).fetchall()
    return {"chats": [dict(row) for row in rows]}


@router.get("/{chat_id}")
def open_chat(chat_id: UUID):
    with get_connection() as connection:
        chat = connection.execute(
            "SELECT id FROM conversations WHERE desktop_id = ?", (str(chat_id),)
        ).fetchone()
        if chat is None:
            raise HTTPException(404, "This chat could not be found.")
        turns = connection.execute(
            """SELECT q.desktop_turn_id AS id, q.content AS question, COALESCE(r.content, '') AS reply,
                      q.desktop_model AS model
               FROM messages q LEFT JOIN messages r
                 ON r.conversation_id = q.conversation_id AND r.desktop_turn_id = q.desktop_turn_id
                 AND r.role = 'assistant'
               WHERE q.conversation_id = ? AND q.role = 'user'
               ORDER BY q.id""",
            (chat["id"],),
        ).fetchall()
    exchanges = [dict(row) for row in turns]
    for exchange in exchanges:
        if exchange["model"] is None:
            del exchange["model"]
    return {"exchanges": exchanges}


@router.delete("/{chat_id}")
def delete_chat(chat_id: UUID):
    with get_connection() as connection:
        connection.execute("BEGIN IMMEDIATE")
        connection.execute("INSERT OR IGNORE INTO deleted_desktop_chats(chat_id) VALUES (?)", (str(chat_id),))
        connection.execute(
            "DELETE FROM messages WHERE conversation_id = (SELECT id FROM conversations WHERE desktop_id = ?)",
            (str(chat_id),),
        )
        connection.execute("DELETE FROM desktop_chat_summaries WHERE chat_id = ?", (str(chat_id),))
        connection.execute("DELETE FROM conversations WHERE desktop_id = ?", (str(chat_id),))
    return {"deleted": True}


@router.put("/{chat_id}/turns/{turn_id}")
def save_turn(chat_id: UUID, turn_id: UUID, turn: DesktopTurn):
    question = turn.question.strip()
    if not question:
        raise HTTPException(400, "Enter a message to save.")

    with get_connection() as connection:
        connection.execute("BEGIN IMMEDIATE")
        chat = connection.execute(
            "SELECT id, title, title_pending FROM conversations WHERE desktop_id = ?", (str(chat_id),)
        ).fetchone()
        if chat is None:
            deleted = connection.execute(
                "SELECT 1 FROM deleted_desktop_chats WHERE chat_id = ?", (str(chat_id),)
            ).fetchone()
            if deleted:
                raise HTTPException(410, "This chat has been deleted.")
            title = " ".join(question.split())
            if len(title) > 60:
                title = title[:59].rstrip() + "…"
            chat = connection.execute(
                "INSERT INTO conversations(desktop_id, title, title_pending) VALUES (?, ?, 1)"
                " RETURNING id, title, title_pending",
                (str(chat_id), title),
            ).fetchone()

        summary = {"title": chat["title"], "needs_title": bool(chat["title_pending"])}
        identifiers = (chat["id"], str(turn_id))
        saved = dict(connection.execute(
            "SELECT role, content FROM messages WHERE conversation_id = ? AND desktop_turn_id = ?",
            identifiers,
        ))
        if "user" in saved and saved["user"] != question:
            raise HTTPException(409, "This turn already contains a different question.")
        old_reply = saved.get("assistant", "")
        if saved and old_reply.startswith(turn.reply):
            return summary
        if not turn.reply.startswith(old_reply):
            raise HTTPException(409, "This turn already contains a different reply.")

        if "user" not in saved:
            connection.execute(
                "INSERT INTO messages(conversation_id, desktop_turn_id, role, content, desktop_model)"
                " VALUES (?, ?, 'user', ?, ?)",
                (*identifiers, question, turn.model),
            )
        if turn.reply:
            if "assistant" in saved:
                connection.execute(
                    "UPDATE messages SET content = ? WHERE conversation_id = ? AND desktop_turn_id = ? AND role = 'assistant'",
                    (turn.reply, *identifiers),
                )
            else:
                connection.execute(
                    "INSERT INTO messages(conversation_id, desktop_turn_id, role, content) VALUES (?, ?, 'assistant', ?)",
                    (*identifiers, turn.reply),
                )
        connection.execute(
            "UPDATE conversations SET updated_at = ? WHERE id = ?",
            (datetime.now(timezone.utc).isoformat(), chat["id"]),
        )
    return summary


@router.post("/{chat_id}/title")
def title_chat(chat_id: UUID, request: TitleRequest):
    with get_connection() as connection:
        connection.execute("BEGIN IMMEDIATE")
        chat = connection.execute(
            "SELECT id, title, title_pending FROM conversations WHERE desktop_id = ?", (str(chat_id),)
        ).fetchone()
        if chat is None:
            raise HTTPException(404, "This chat could not be found.")
        fallback = {"title": chat["title"]}
        if not chat["title_pending"]:
            return fallback
        messages = dict(connection.execute(
            "SELECT role, substr(content, 1, 1500) FROM messages WHERE conversation_id = ? AND desktop_turn_id = ?",
            (chat["id"], str(request.turn_id)),
        ))
        if not messages.get("assistant", "").strip() or not messages.get("user", "").strip():
            return fallback
        connection.execute("UPDATE conversations SET title_pending = 0 WHERE id = ?", (chat["id"],))

    try:
        key = read_openai_key()
    except HTTPException:
        return fallback
    title = generate_chat_title(key, messages["user"], messages["assistant"])
    if not title:
        return fallback
    with get_connection() as connection:
        connection.execute("UPDATE conversations SET title = ? WHERE id = ?", (title, chat["id"]))
    return {"title": title}
