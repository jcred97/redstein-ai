from datetime import datetime, timezone
from uuid import UUID, uuid4

from app.db.session import get_connection


class ChatNotFound(Exception):
    pass


class ChatDeleted(Exception):
    pass


class TurnConflict(Exception):
    pass


SUMMARY_COLUMNS = """desktop_id AS id, title, pinned, archived,
                     strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) AS updatedAt"""


def _summary(row):
    return {**row, "pinned": bool(row["pinned"]), "archived": bool(row["archived"])}


def list_chats():
    with get_connection() as connection:
        rows = connection.execute(
            f"""SELECT {SUMMARY_COLUMNS} FROM conversations
                WHERE desktop_id IS NOT NULL ORDER BY updated_at DESC, conversations.id DESC"""
        ).fetchall()
    return [_summary(row) for row in rows]


def update_chat(chat_id: UUID, *, title: str | None = None, pinned: bool | None = None,
                archived: bool | None = None):
    with get_connection() as connection:
        row = connection.execute(
            f"""UPDATE conversations
                SET title = COALESCE(:title, title),
                    title_pending = CASE WHEN :title IS NULL THEN title_pending ELSE 0 END,
                    manual_title = CASE WHEN :title IS NULL THEN manual_title ELSE 1 END,
                    pinned = COALESCE(:pinned, pinned),
                    archived = COALESCE(:archived, archived)
                WHERE desktop_id = :chat_id RETURNING {SUMMARY_COLUMNS}""",
            {"chat_id": str(chat_id), "title": title, "pinned": pinned, "archived": archived},
        ).fetchone()
        if row is None:
            raise ChatNotFound("This chat could not be found.")
        return _summary(row)


def _exchanges(connection, conversation_id: int):
    turns = connection.execute(
        """SELECT q.desktop_turn_id AS id, q.content AS question, COALESCE(r.content, '') AS reply,
                  q.desktop_model AS model,
                  strftime('%Y-%m-%dT%H:%M:%SZ', q.created_at) AS questionAt,
                  strftime('%Y-%m-%dT%H:%M:%SZ', r.created_at) AS replyAt
           FROM messages q LEFT JOIN messages r
             ON r.conversation_id = q.conversation_id AND r.desktop_turn_id = q.desktop_turn_id
             AND r.role = 'assistant'
           WHERE q.conversation_id = ? AND q.role = 'user'
           ORDER BY q.id""",
        (conversation_id,),
    ).fetchall()
    return [{key: row[key] for key in row.keys() if row[key] is not None} for row in turns]


def open_chat(chat_id: UUID):
    with get_connection() as connection:
        chat = connection.execute(
            "SELECT id FROM conversations WHERE desktop_id = ?", (str(chat_id),)
        ).fetchone()
        if chat is None:
            raise ChatNotFound("This chat could not be found.")
        return _exchanges(connection, chat["id"])


def _short_title(text: str) -> str:
    title = " ".join(text.split())
    return title if len(title) <= 60 else title[:59].rstrip() + "…"


def branch_chat(chat_id: UUID, turn_id: UUID, question: str, model: str):
    branch_id = str(uuid4())
    title = _short_title("Branch · " + question)
    with get_connection() as connection:
        connection.execute("BEGIN IMMEDIATE")
        selected = connection.execute(
            """SELECT m.id, m.conversation_id FROM messages m
               JOIN conversations c ON c.id = m.conversation_id
               WHERE c.desktop_id = ? AND m.desktop_turn_id = ? AND m.role = 'user'""",
            (str(chat_id), str(turn_id)),
        ).fetchone()
        if selected is None:
            raise ChatNotFound("This message could not be found in the selected chat.")
        branch, updated_at = connection.execute(
            "INSERT INTO conversations(desktop_id, title, title_pending, updated_at) VALUES (?, ?, 0, ?)"
            " RETURNING id, strftime('%Y-%m-%dT%H:%M:%fZ', updated_at)",
            (branch_id, title, datetime.now(timezone.utc).isoformat()),
        ).fetchone()
        connection.execute(
            """INSERT INTO messages(conversation_id, desktop_turn_id, role, content, desktop_model, created_at)
               SELECT ?, desktop_turn_id, role, content, desktop_model, created_at FROM messages
               WHERE conversation_id = ? AND id < ? AND role IN ('user', 'assistant') ORDER BY id""",
            (branch, selected["conversation_id"], selected["id"]),
        )
        connection.execute(
            "INSERT INTO messages(conversation_id, desktop_turn_id, role, content, desktop_model)"
            " VALUES (?, ?, 'user', ?, ?)",
            (branch, str(uuid4()), question, model),
        )
        return {"id": branch_id, "title": title, "updatedAt": updated_at, "exchanges": _exchanges(connection, branch)}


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


def _saved_turn(connection, identifiers):
    row = connection.execute(
        """SELECT c.title, c.title_pending, strftime('%Y-%m-%dT%H:%M:%fZ', c.updated_at) AS updatedAt,
                  strftime('%Y-%m-%dT%H:%M:%SZ', q.created_at) AS questionAt,
                  strftime('%Y-%m-%dT%H:%M:%SZ', r.created_at) AS replyAt
           FROM conversations c JOIN messages q ON c.id = q.conversation_id
           LEFT JOIN messages r ON r.conversation_id = c.id AND r.desktop_turn_id = q.desktop_turn_id
             AND r.role = 'assistant'
           WHERE c.id = ? AND q.desktop_turn_id = ? AND q.role = 'user'""",
        identifiers,
    ).fetchone()
    result = {key: row[key] for key in row.keys() if row[key] is not None}
    result["needs_title"] = bool(result.pop("title_pending"))
    return result


def save_turn(chat_id: UUID, turn_id: UUID, question: str, reply: str, model: str | None):
    with get_connection() as connection:
        connection.execute("BEGIN IMMEDIATE")
        chat = connection.execute(
            "SELECT id FROM conversations WHERE desktop_id = ?", (str(chat_id),)
        ).fetchone()
        if chat is None:
            deleted = connection.execute(
                "SELECT 1 FROM deleted_desktop_chats WHERE chat_id = ?", (str(chat_id),)
            ).fetchone()
            if deleted:
                raise ChatDeleted("This chat has been deleted.")
            title = _short_title(question)
            chat = connection.execute(
                "INSERT INTO conversations(desktop_id, title, title_pending) VALUES (?, ?, 1)"
                " RETURNING id",
                (str(chat_id), title),
            ).fetchone()

        identifiers = (chat["id"], str(turn_id))
        saved = dict(connection.execute(
            "SELECT role, content FROM messages WHERE conversation_id = ? AND desktop_turn_id = ?",
            identifiers,
        ))
        if "user" in saved and saved["user"] != question:
            raise TurnConflict("This turn already contains a different question.")
        old_reply = saved.get("assistant", "")
        if saved and old_reply.startswith(reply):
            return _saved_turn(connection, identifiers)
        if not reply.startswith(old_reply):
            raise TurnConflict("This turn already contains a different reply.")

        if "user" not in saved:
            connection.execute(
                "INSERT INTO messages(conversation_id, desktop_turn_id, role, content, desktop_model)"
                " VALUES (?, ?, 'user', ?, ?)",
                (*identifiers, question, model),
            )
        if reply:
            if "assistant" in saved:
                connection.execute(
                    "UPDATE messages SET content = ? WHERE conversation_id = ? AND desktop_turn_id = ? AND role = 'assistant'",
                    (reply, *identifiers),
                )
            else:
                connection.execute(
                    "INSERT INTO messages(conversation_id, desktop_turn_id, role, content) VALUES (?, ?, 'assistant', ?)",
                    (*identifiers, reply),
                )
        connection.execute(
            "UPDATE conversations SET updated_at = ? WHERE id = ?",
            (datetime.now(timezone.utc).isoformat(), chat["id"]),
        )
        return _saved_turn(connection, identifiers)


def claim_title(chat_id: UUID, turn_id: UUID):
    with get_connection() as connection:
        connection.execute("BEGIN IMMEDIATE")
        chat = connection.execute(
            "SELECT id, title, title_pending FROM conversations WHERE desktop_id = ?", (str(chat_id),)
        ).fetchone()
        if chat is None:
            raise ChatNotFound("This chat could not be found.")
        if not chat["title_pending"]:
            return chat["title"], None
        messages = dict(connection.execute(
            "SELECT role, substr(content, 1, 1500) FROM messages WHERE conversation_id = ? AND desktop_turn_id = ?",
            (chat["id"], str(turn_id)),
        ))
        if not messages.get("assistant", "").strip() or not messages.get("user", "").strip():
            return chat["title"], None
        connection.execute("UPDATE conversations SET title_pending = 0 WHERE id = ?", (chat["id"],))
    return chat["title"], messages


def update_title(chat_id: UUID, title: str):
    with get_connection() as connection:
        row = connection.execute(
            """UPDATE conversations SET title = CASE WHEN manual_title THEN title ELSE ? END
               WHERE desktop_id = ? RETURNING title""", (title, str(chat_id))
        ).fetchone()
        return row["title"] if row else None


def active_history(chat_id: UUID, turn_id: UUID, question: str, model: str) -> list[dict[str, str]]:
    with get_connection() as connection:
        current = connection.execute(
            """SELECT m.id, m.conversation_id, m.content, m.desktop_model FROM messages m
               JOIN conversations c ON c.id = m.conversation_id
               WHERE c.desktop_id = ? AND m.desktop_turn_id = ? AND m.role = 'user'""",
            (str(chat_id), str(turn_id)),
        ).fetchone()
        if current is None:
            raise ChatNotFound("This message could not be found in the selected chat.")
        if question != current["content"]:
            raise TurnConflict("The question does not match the saved message.")
        if current["desktop_model"] is not None and model != current["desktop_model"]:
            raise TurnConflict("The selected model does not match the saved message.")

        rows = connection.execute(
            """SELECT role, content FROM messages
               WHERE conversation_id = ? AND id < ? AND role IN ('user', 'assistant')
               ORDER BY id""",
            (current["conversation_id"], current["id"]),
        ).fetchall()
    return [dict(row) for row in rows]


def get_summary(chat_id: UUID, input_hash: str) -> str | None:
    with get_connection() as connection:
        saved = connection.execute(
            "SELECT summary FROM desktop_chat_summaries WHERE chat_id = ? AND input_hash = ?",
            (str(chat_id), input_hash),
        ).fetchone()
    return saved["summary"] if saved else None


def save_summary(chat_id: UUID, input_hash: str, summary: str):
    with get_connection() as connection:
        connection.execute(
            """INSERT OR IGNORE INTO desktop_chat_summaries(chat_id, input_hash, summary)
               SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM conversations WHERE desktop_id = ?)""",
            (str(chat_id), input_hash, summary, str(chat_id)),
        )
