import base64
from datetime import datetime, timezone
from uuid import UUID, uuid4

from app.ai.chat_context import ContextLimitExceeded, plan_history
from app.db.session import get_connection
from app.db.project_repository import Workspace, require_project


class ChatNotFound(Exception):
    pass


class ChatDeleted(Exception):
    pass


class TurnConflict(Exception):
    pass


IMAGE_REFERENCE_MIME = "application/x-redstein-image-reference"
LLAMA_CONNECTIONS = ("llama-cpp", "llama-cpp-uncensored")
ROUTING_COLUMNS = """desktop_provider AS provider, desktop_connection AS connection, desktop_mode AS mode,
                     desktop_id IN (SELECT chat_id FROM desktop_local_only) AS localOnly"""
SUMMARY_COLUMNS = f"""desktop_id AS id, title, pinned, archived, project_id AS projectId, {ROUTING_COLUMNS},
                     CASE WHEN desktop_mode = 'codex' OR desktop_provider = 'llama.cpp' THEN COALESCE((
                         SELECT desktop_model FROM messages WHERE conversation_id = conversations.id
                         AND role = 'user'
                         AND (desktop_mode = 'codex' OR turn_connection IN ('llama-cpp', 'llama-cpp-uncensored'))
                         ORDER BY id DESC LIMIT 1
                     ), (
                         SELECT model FROM desktop_llama_continuations WHERE conversation_id = conversations.id
                     )) END AS model,
                     strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) AS updatedAt"""


def _summary(row):
    summary = {key: row[key] for key in row.keys() if row[key] is not None}
    return {**summary, "pinned": bool(row["pinned"]), "archived": bool(row["archived"]),
            "localOnly": bool(row["localOnly"])}


def list_chats(*, workspace: Workspace = "chat"):
    with get_connection() as connection:
        rows = connection.execute(
            f"""SELECT {SUMMARY_COLUMNS} FROM conversations
                WHERE desktop_workspace = ? ORDER BY updated_at DESC, conversations.id DESC""", (workspace,),
        ).fetchall()
    return [_summary(row) for row in rows]


UNCHANGED = object()


def _chat_project(connection, project_id: UUID | None, workspace: Workspace, chat=None):
    if workspace == "coding" and project_id is None:
        raise TurnConflict("Choose a Coding project to continue.")
    destination = require_project(connection, project_id, workspace=workspace)
    if workspace == "coding" and chat and chat["project_id"] != destination:
        raise TurnConflict("The Coding project changed. Reopen the chat before continuing.")
    return destination


def update_chat(chat_id: UUID, *, title: str | None = None, pinned: bool | None = None,
                archived: bool | None = None, project_id=UNCHANGED, workspace: Workspace = "chat"):
    with get_connection() as connection:
        connection.execute("BEGIN IMMEDIATE")
        move = project_id is not UNCHANGED
        destination = _chat_project(connection, project_id, workspace) if move else None
        row = connection.execute(
            f"""UPDATE conversations
                SET title = COALESCE(:title, title),
                    title_pending = CASE WHEN :title IS NULL THEN title_pending ELSE 0 END,
                    manual_title = CASE WHEN :title IS NULL THEN manual_title ELSE 1 END,
                    pinned = COALESCE(:pinned, pinned),
                    project_id = CASE WHEN :move THEN :destination ELSE project_id END,
                    archived = COALESCE(:archived, archived)
                WHERE desktop_id = :chat_id AND desktop_workspace = :workspace RETURNING {SUMMARY_COLUMNS}""",
            {"chat_id": str(chat_id), "title": title, "pinned": pinned, "archived": archived,
             "move": move, "destination": destination, "workspace": workspace},
        ).fetchone()
        if row is None:
            raise ChatNotFound("This chat could not be found.")
        return _summary(row)


def move_to_coding(chat_id: UUID, project_id: UUID):
    with get_connection() as connection:
        connection.execute("BEGIN IMMEDIATE")
        chat = _workspace_chat(connection, chat_id, "chat")
        if chat is None:
            raise ChatNotFound("This chat could not be found.")
        if chat["mode"] != "codex" or chat["connection"] != "chatgpt" or chat["localOnly"]:
            raise TurnConflict("Only Codex conversations can move to Coding.")
        destination = _chat_project(connection, project_id, "coding")
        row = connection.execute(
            f"""UPDATE conversations SET desktop_workspace = 'coding', project_id = ?
                WHERE id = ? RETURNING {SUMMARY_COLUMNS}""",
            (destination, chat["id"]),
        ).fetchone()
        return _summary(row)


def _store_files(connection, message_id: int, attachments: list[dict]):
    connection.executemany(
        "INSERT INTO desktop_attachments(message_id, position, name, mime, data) VALUES (?, ?, ?, ?, ?)",
        ((message_id, index, file["name"], file["mime"], base64.b64decode(file["data"], validate=True))
         for index, file in enumerate(attachments)),
    )


def _files(connection, identifiers):
    rows = connection.execute(
        """SELECT a.name, a.mime, a.data FROM desktop_attachments a JOIN messages m ON m.id = a.message_id
           WHERE m.conversation_id = ? AND m.desktop_turn_id = ? AND m.role = 'user'
           ORDER BY a.position""", identifiers,
    )
    return [{"name": name, "mime": mime, "data": base64.b64encode(data).decode("ascii")}
            for name, mime, data in rows]


def turn_attachments(chat_id: UUID, turn_id: UUID) -> list[dict]:
    with get_connection() as connection:
        chat = connection.execute(
            "SELECT id FROM conversations WHERE desktop_id = ? AND desktop_workspace = 'chat'", (str(chat_id),)
        ).fetchone()
        return _files(connection, (chat["id"], str(turn_id))) if chat else []


def turn_image(chat_id: UUID, turn_id: UUID, position: int, *, workspace: Workspace = "chat") -> dict | None:
    with get_connection() as connection:
        row = connection.execute(
            """SELECT a.mime, a.data FROM desktop_attachments a
               JOIN messages m ON m.id = a.message_id
               JOIN conversations c ON c.id = m.conversation_id
               WHERE c.desktop_id = ? AND c.desktop_workspace = ? AND m.desktop_turn_id = ? AND m.role = 'user'
                 AND a.position = ? AND a.mime IN ('image/png', 'image/jpeg', 'image/webp')""",
            (str(chat_id), workspace, str(turn_id), position),
        ).fetchone()
    if row is None:
        return None
    return {"mime": row["mime"], "data": base64.b64encode(row["data"]).decode("ascii")}


def reply_image(chat_id: UUID, turn_id: UUID) -> dict[str, str] | None:
    with get_connection() as connection:
        row = connection.execute(
            """SELECT a.mime, a.data FROM desktop_attachments a
               JOIN messages m ON m.id = a.message_id
               JOIN conversations c ON c.id = m.conversation_id
               WHERE c.desktop_id = ? AND c.desktop_workspace = 'chat' AND c.desktop_mode = 'chat'
                 AND c.desktop_provider IN ('llama.cpp', 'openai')
                 AND m.desktop_turn_id = ? AND m.role = 'assistant' AND a.position = 0
                 AND (a.mime = 'image/png' OR (a.mime = ? AND c.desktop_provider = 'llama.cpp'))""",
            (str(chat_id), str(turn_id), IMAGE_REFERENCE_MIME),
        ).fetchone()
    if row is None:
        return None
    key = "imageRef" if row["mime"] == IMAGE_REFERENCE_MIME else "image"
    return {key: base64.b64encode(row["data"]).decode("ascii")}


def _add_metadata(connection, conversation_id, by_turn, turn_id=None):
    query = """SELECT m.desktop_turn_id, m.role, a.name, a.mime, length(a.data)
               FROM messages m JOIN desktop_attachments a ON a.message_id = m.id
               WHERE m.conversation_id = ?"""
    params = [conversation_id]
    if turn_id is not None:
        query += " AND m.desktop_turn_id = ?"
        params.append(turn_id)
    for turn, role, name, mime, size in connection.execute(query + " ORDER BY m.id, a.position", params):
        if role == "assistant" and mime in ("image/png", IMAGE_REFERENCE_MIME):
            by_turn[turn]["replyImage"] = True
        elif role == "user":
            by_turn[turn].setdefault("attachments", []).append({"name": name, "mime": mime, "size": size})


def _exchanges(connection, conversation_id: int):
    turns = connection.execute(
        """SELECT q.desktop_turn_id AS id, q.content AS question, COALESCE(r.content, '') AS reply,
                  q.desktop_model AS model, q.desktop_effort AS effort,
                  COALESCE(q.turn_connection, 'openai-api') AS connection,
                  strftime('%Y-%m-%dT%H:%M:%SZ', q.created_at) AS questionAt,
                  strftime('%Y-%m-%dT%H:%M:%SZ', r.created_at) AS replyAt
           FROM messages q LEFT JOIN messages r
             ON r.conversation_id = q.conversation_id AND r.desktop_turn_id = q.desktop_turn_id
             AND r.role = 'assistant'
           WHERE q.conversation_id = ? AND q.role = 'user'
           ORDER BY q.id""",
        (conversation_id,),
    ).fetchall()
    exchanges = [{key: row[key] for key in row.keys() if row[key] is not None} for row in turns]
    _add_metadata(connection, conversation_id, {exchange["id"]: exchange for exchange in exchanges})
    return exchanges


def _workspace_chat(connection, chat_id: UUID, workspace: Workspace):
    chat = connection.execute(
        f"""SELECT id, title, project_id, desktop_workspace, desktop_account_key, {ROUTING_COLUMNS}
            FROM conversations WHERE desktop_id = ?""", (str(chat_id),)
    ).fetchone()
    if chat is not None and chat["desktop_workspace"] != workspace:
        raise ChatNotFound("This chat could not be found.")
    if chat is None:
        lock = connection.execute(
            "SELECT workspace FROM desktop_local_only WHERE chat_id = ?", (str(chat_id),)
        ).fetchone()
        if lock is not None and lock["workspace"] != workspace:
            raise ChatNotFound("This chat could not be found.")
    return chat


def _deleted(connection, chat_id: UUID, workspace: Workspace) -> bool:
    marker = connection.execute(
        "SELECT workspace FROM deleted_desktop_chats WHERE chat_id = ?", (str(chat_id),)
    ).fetchone()
    if marker is not None and marker["workspace"] != workspace:
        raise ChatNotFound("This chat could not be found.")
    return marker is not None


def _check_local_text(turns):
    if not turns or any(not turn["question"].strip() or not turn["reply"].strip()
                        or turn.get("attachments") or turn.get("effort") for turn in turns):
        raise TurnConflict("Only completed local text exchanges can be continued.")


def _check_ollama_prefix(turns, target, locked, workspace):
    expected = "ollama-uncensored" if target == "llama-cpp-uncensored" else "ollama"
    if target and turns[-1]["connection"] != expected:
        raise TurnConflict("Choose the same category as the last Ollama model.")
    if workspace == "coding" and locked != (expected == "ollama-uncensored"):
        raise TurnConflict("The local-only lock does not match this Coding connection.")
    for turn in turns:
        name = (turn.get("model") or "").strip().lower()
        modified = "uncensored" in name or "abliterated" in name
        source = "ollama-uncensored" if modified else "ollama"
        if (not name or "embed" in name or name.endswith(("-cloud", ":cloud"))
                or turn["connection"] != source or (modified and not locked)
                or (workspace == "coding" and source != expected)):
            raise TurnConflict("This history requires a verified local Ollama conversation.")


def _library_model_id(value):
    try:
        return isinstance(value, str) and str(UUID(value)) == value
    except ValueError:
        return False


def _llama_history(connection, chat, turns):
    _check_local_text(turns)
    binding = connection.execute(
        "SELECT * FROM desktop_llama_continuations WHERE conversation_id = ?", (chat["id"],)
    ).fetchone()
    target = chat["connection"]
    coding = chat["desktop_workspace"] == "coding"
    boundary = None
    if target not in LLAMA_CONNECTIONS:
        raise TurnConflict("Could not verify the local connection.")
    if binding:
        boundary = binding["inherited_through"]
        end = next((i + 1 for i, turn in enumerate(turns) if turn["id"] == boundary), None)
        if (not end or turns[end - 1].get("model") != binding["source_model"]
                or not _library_model_id(binding["model"]) or (binding["local_only"] and not chat["localOnly"])
                or (coding and chat["localOnly"] != binding["local_only"])):
            raise TurnConflict("Could not verify the copied Ollama history.")
        original_target = target if coding or end == len(turns) else None
        _check_ollama_prefix(turns[:end], original_target, binding["local_only"], chat["desktop_workspace"])
        turns = turns[end:]
        if not turns:
            return binding["model"], boundary
    model = turns[-1].get("model")
    if turns[-1]["connection"] != target or (coding and binding and model != binding["model"]):
        raise TurnConflict("Could not verify the library model for this conversation.")
    for turn in turns:
        if turn["connection"] not in LLAMA_CONNECTIONS or not _library_model_id(turn.get("model")):
            raise TurnConflict("Could not verify the library model for this conversation.")
        if turn["connection"] == "llama-cpp-uncensored" and not chat["localOnly"]:
            raise TurnConflict("The Uncensored conversation requires its local-only lock.")
        if coding and (turn["connection"] != target or turn["model"] != model):
            raise TurnConflict("Could not verify the library model for this Coding conversation.")
    return model, boundary


def load_chat(chat_id: UUID, *, workspace: Workspace = "chat"):
    with get_connection() as connection:
        connection.execute("BEGIN")
        chat = _workspace_chat(connection, chat_id, workspace)
        if chat is None:
            raise ChatNotFound("This chat could not be found.")
        result = {
            "provider": chat["provider"], "connection": chat["connection"], "mode": chat["mode"],
            "localOnly": bool(chat["localOnly"]),
            "exchanges": _exchanges(connection, chat["id"]),
        }
        if (workspace == "coding" or chat["provider"] in ("ollama", "llama.cpp")) and chat["project_id"]:
            result["projectId"] = require_project(connection, UUID(chat["project_id"]), workspace=workspace)
        if chat["provider"] == "llama.cpp":
            try:
                result["model"], boundary = _llama_history(connection, chat, result["exchanges"])
            except TurnConflict as error:
                raise ChatNotFound(str(error)) from None
            if boundary:
                result["inheritedThrough"] = boundary
        elif workspace == "coding" and chat["provider"] == "ollama" and result["exchanges"]:
            result["model"] = result["exchanges"][-1]["model"]
        if chat["connection"] == "chatgpt" or chat["desktop_account_key"]:
            result["accountKey"] = chat["desktop_account_key"]
        if chat["mode"] == "codex":
            latest = _codex_turn(connection, chat["id"])
            if latest is None or not latest["thread_id"]:
                raise ChatNotFound("The Codex thread could not be found.")
            result["codexThreadId"] = latest["thread_id"]
            result["model"] = latest["desktop_model"]
        return result


def open_chat(chat_id: UUID, *, workspace: Workspace = "chat"):
    return load_chat(chat_id, workspace=workspace)["exchanges"]


def _short_title(text: str, *, whole_words: bool = False) -> str:
    title = " ".join(text.split())
    if len(title) <= 60:
        return title
    prefix = title[:59]
    if whole_words and title[59] != " " and " " in prefix:
        prefix = prefix.rsplit(" ", 1)[0]
    return prefix.rstrip() + "…"


def _context_history(connection, conversation_id: int, before_id: int | None = None) -> list[dict[str, str]]:
    rows = connection.execute(
        """SELECT desktop_turn_id, role, content, desktop_context_checked FROM messages
           WHERE conversation_id = ? AND (? IS NULL OR id < ?) AND role IN ('user', 'assistant')
           ORDER BY id""",
        (conversation_id, before_id, before_id),
    ).fetchall()
    answered = {row["desktop_turn_id"] for row in rows if row["role"] == "assistant"}
    original = []
    history = []
    for row in rows:
        message = {"role": row["role"], "content": row["content"]}
        if row["role"] == "user" and row["desktop_turn_id"] not in answered:
            # Older clients counted even rejected questions. New drafts use filtered
            # history, but an earlier partial reply can grow after the draft was saved.
            previous = history if row["desktop_context_checked"] else original
            try:
                plan_history(previous, message["content"])
            except ContextLimitExceeded:
                original.append(message)
                continue
        original.append(message)
        history.append(message)
    return history


def branch_chat(chat_id: UUID, turn_id: UUID, question: str, model: str,
                attachments: list[dict] | None = None, *, workspace: Workspace = "chat"):
    branch_id = str(uuid4())
    title = _short_title("Branch · " + question)
    with get_connection() as connection:
        connection.execute("BEGIN IMMEDIATE")
        selected = connection.execute(
            """SELECT m.id, m.conversation_id, c.project_id, c.desktop_workspace FROM messages m
               JOIN conversations c ON c.id = m.conversation_id
               WHERE c.desktop_id = ? AND c.desktop_workspace = ? AND m.desktop_turn_id = ? AND m.role = 'user'
                 AND (c.project_id IS NULL OR EXISTS (
                     SELECT 1 FROM desktop_projects p WHERE p.id = c.project_id AND p.workspace = c.desktop_workspace
                 ))
                 AND c.desktop_provider = 'openai' AND c.desktop_connection = 'openai-api' AND c.desktop_mode = 'chat'
                 AND c.desktop_account_key IS NULL AND c.desktop_id NOT IN (SELECT chat_id FROM desktop_local_only)""",
            (str(chat_id), workspace, str(turn_id)),
        ).fetchone()
        if selected is None:
            raise ChatNotFound("This message could not be found in the selected chat.")
        plan_history(_context_history(connection, selected["conversation_id"], selected["id"]), question)
        branch, updated_at = connection.execute(
            """INSERT INTO conversations(desktop_id, title, title_pending, updated_at, project_id,
                                         desktop_provider, desktop_connection, desktop_mode, desktop_workspace)
               VALUES (?, ?, 0, ?, ?, 'openai', 'openai-api', 'chat', ?)
               RETURNING id, strftime('%Y-%m-%dT%H:%M:%fZ', updated_at)""",
            (branch_id, title, datetime.now(timezone.utc).isoformat(), selected["project_id"],
             selected["desktop_workspace"]),
        ).fetchone()
        connection.execute(
            """INSERT INTO messages(conversation_id, desktop_turn_id, role, content, desktop_model, created_at,
                                    desktop_context_checked, desktop_effort, turn_connection)
               SELECT ?, desktop_turn_id, role, content, desktop_model, created_at, desktop_context_checked, desktop_effort, turn_connection
               FROM messages
               WHERE conversation_id = ? AND id < ? AND role IN ('user', 'assistant') ORDER BY id""",
            (branch, selected["conversation_id"], selected["id"]),
        )
        connection.execute(
            """INSERT INTO desktop_attachments(message_id, position, name, mime, data)
               SELECT copy.id, a.position, a.name, a.mime, a.data
               FROM messages copy JOIN messages source ON source.desktop_turn_id = copy.desktop_turn_id
               JOIN desktop_attachments a ON a.message_id = source.id
               WHERE copy.conversation_id = ? AND source.conversation_id = ?
                 AND copy.role = source.role""",
            (branch, selected["conversation_id"]),
        )
        message_id = connection.execute(
            "INSERT INTO messages(conversation_id, desktop_turn_id, role, content, desktop_model, desktop_context_checked, turn_connection)"
            " VALUES (?, ?, 'user', ?, ?, 1, 'openai-api')",
            (branch, str(uuid4()), question, model),
        ).lastrowid
        if attachments is None:
            connection.execute(
                """INSERT INTO desktop_attachments(message_id, position, name, mime, data)
                   SELECT ?, position, name, mime, data FROM desktop_attachments WHERE message_id = ?""",
                (message_id, selected["id"]),
            )
        else:
            _store_files(connection, message_id, attachments)
        result = {"id": branch_id, "title": title, "updatedAt": updated_at, "exchanges": _exchanges(connection, branch)}
        if selected["project_id"]:
            result["projectId"] = selected["project_id"]
        return result


def delete_chat(chat_id: UUID, *, workspace: Workspace = "chat"):
    with get_connection() as connection:
        connection.execute("BEGIN IMMEDIATE")
        chat = _workspace_chat(connection, chat_id, workspace)
        if _deleted(connection, chat_id, workspace):
            return
        connection.execute(
            "INSERT INTO deleted_desktop_chats(chat_id, workspace) VALUES (?, ?)", (str(chat_id), workspace)
        )
        if chat is None:
            return
        connection.execute(
            """DELETE FROM desktop_codex_threads WHERE message_id IN (
                   SELECT id FROM messages WHERE conversation_id = ?)""", (chat["id"],)
        )
        connection.execute(
            """DELETE FROM desktop_attachments WHERE message_id IN (
                   SELECT id FROM messages WHERE conversation_id = ?)""", (chat["id"],)
        )
        connection.execute("DELETE FROM messages WHERE conversation_id = ?", (chat["id"],))
        connection.execute("DELETE FROM desktop_chat_summaries WHERE chat_id = ?", (str(chat_id),))
        connection.execute("DELETE FROM desktop_llama_continuations WHERE conversation_id = ?", (chat["id"],))
        connection.execute("DELETE FROM conversations WHERE id = ?", (chat["id"],))


def _saved_turn(connection, identifiers):
    row = connection.execute(
        f"""SELECT c.title, c.title_pending, c.project_id AS projectId, {ROUTING_COLUMNS},
                  CASE WHEN c.desktop_mode = 'codex' OR c.desktop_provider = 'llama.cpp' THEN q.desktop_model END AS model,
                  strftime('%Y-%m-%dT%H:%M:%fZ', c.updated_at) AS updatedAt,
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
    result["localOnly"] = bool(result["localOnly"])
    conversation_id, turn_id = identifiers
    _add_metadata(connection, conversation_id, {turn_id: result}, turn_id)
    return result


def _check_previous_turn(connection, conversation_id: int, previous_turn_id: UUID | None):
    last = connection.execute(
        """SELECT desktop_turn_id FROM messages
           WHERE conversation_id = ? AND role = 'user' ORDER BY id DESC LIMIT 1""",
        (conversation_id,),
    ).fetchone()
    expected = str(previous_turn_id) if previous_turn_id else None
    if (last["desktop_turn_id"] if last else None) != expected:
        raise TurnConflict("The conversation changed. Reopen it before continuing.")


def is_local_only(connection, chat_id: UUID):
    return connection.execute("SELECT 1 FROM desktop_local_only WHERE chat_id = ?", (str(chat_id),)).fetchone() is not None


def chat_route(chat_id: UUID, *, workspace: Workspace = "chat", project_id: UUID | None = None):
    with get_connection() as connection:
        connection.execute("BEGIN")
        saved = _workspace_chat(connection, chat_id, workspace)
        deleted = _deleted(connection, chat_id, workspace)
        route = {"exists": saved is not None, "localOnly": deleted or is_local_only(connection, chat_id)}
        if saved and saved["provider"] in ("llama.cpp", "ollama"):
            route["provider"] = saved["provider"]
        if workspace == "coding":
            route["projectId"] = _chat_project(connection, project_id, workspace, saved)
        return route


def _check_chatgpt_history(connection, conversation_id: int):
    unsupported = connection.execute(
        """SELECT 1 FROM messages q WHERE q.conversation_id = ? AND q.role = 'user' AND (
             EXISTS (SELECT 1 FROM desktop_attachments WHERE message_id = q.id)
             OR (COALESCE(q.turn_connection, 'openai-api') != 'openai-api'
                 AND NOT EXISTS (SELECT 1 FROM messages r WHERE r.conversation_id = q.conversation_id
                    AND r.desktop_turn_id = q.desktop_turn_id AND r.role = 'assistant' AND trim(r.content) != ''))
           ) LIMIT 1""", (conversation_id,)
    ).fetchone()
    if unsupported:
        raise TurnConflict("This history cannot be used with ChatGPT. Check for attachments or incomplete non-API replies.")


def _mark_local_only(connection, chat_id: UUID, workspace: Workspace):
    connection.execute(
        "INSERT OR IGNORE INTO desktop_local_only(chat_id, workspace) VALUES (?, ?)", (str(chat_id), workspace)
    )
    connection.execute("UPDATE conversations SET title_pending = 0 WHERE desktop_id = ?", (str(chat_id),))
    connection.execute("DELETE FROM desktop_chat_summaries WHERE chat_id = ?", (str(chat_id),))


def lock_local(chat_id: UUID, previous_turn_id: UUID | None, account_key: UUID | None, *,
               workspace: Workspace = "chat", project_id: UUID | None = None, chat_connection: str | None = None):
    with get_connection() as connection:
        connection.execute("BEGIN IMMEDIATE")
        chat = _workspace_chat(connection, chat_id, workspace)
        if _deleted(connection, chat_id, workspace):
            raise ChatDeleted("This chat has been deleted.")
        if workspace == "coding":
            _chat_project(connection, project_id, workspace, chat)
            if (chat_connection != "llama-cpp-uncensored"
                    or (chat and chat["connection"] != chat_connection)):
                raise TurnConflict("Start a new Coding chat to use an Uncensored model.")
        if chat and chat["provider"] == "ollama":
            raise TurnConflict("This saved conversation is read-only. Start a new chat.")
        if chat and chat["provider"] != "llama.cpp":
            raise TurnConflict("Start a new chat to use a local model.")
        if chat:
            _check_previous_turn(connection, chat["id"], previous_turn_id)
            _llama_history(connection, chat, _exchanges(connection, chat["id"]))
            if account_key and chat["desktop_account_key"] != str(account_key):
                raise TurnConflict("This chat is not linked to the selected ChatGPT account.")
        elif previous_turn_id or account_key:
            raise TurnConflict("The conversation changed. Reopen it before continuing.")
        _mark_local_only(connection, chat_id, workspace)


def bind_chatgpt(chat_id: UUID, account_key: UUID, previous_turn_id: UUID, *, workspace: Workspace = "chat"):
    with get_connection() as connection:
        connection.execute("BEGIN IMMEDIATE")
        chat = connection.execute(
            """SELECT id, desktop_account_key FROM conversations WHERE desktop_id = ? AND desktop_workspace = ?
               AND desktop_provider = 'openai' AND desktop_connection = 'chatgpt' AND desktop_mode = 'chat'
               AND desktop_id NOT IN (SELECT chat_id FROM desktop_local_only)""",
            (str(chat_id), workspace),
        ).fetchone()
        if chat is None:
            raise ChatNotFound("This ChatGPT conversation could not be found.")
        if chat["desktop_account_key"] not in (None, str(account_key)):
            raise TurnConflict("This conversation belongs to a different ChatGPT account.")
        _check_previous_turn(connection, chat["id"], previous_turn_id)
        connection.execute("UPDATE conversations SET desktop_account_key = ? WHERE id = ?", (str(account_key), chat["id"]))


def _codex_turn(connection, conversation_id, before_id=None):
    return connection.execute(
        """SELECT m.desktop_turn_id, m.desktop_model, t.thread_id FROM messages m
           LEFT JOIN desktop_codex_threads t ON t.message_id = m.id
           WHERE m.conversation_id = ? AND m.role = 'user' AND (? IS NULL OR m.id < ?)
           ORDER BY m.id DESC LIMIT 1""",
        (conversation_id, before_id, before_id),
    ).fetchone()


def _check_codex_turn(connection, conversation_id, message_id, thread_id, previous_turn_id, previous_thread_id,
                      *, required_model):
    previous = _codex_turn(connection, conversation_id, before_id=message_id)
    if previous:
        if (previous["desktop_turn_id"] != str(previous_turn_id) or
                previous["thread_id"] != str(previous_thread_id) or
                (required_model is not None and previous["desktop_model"] != required_model)):
            raise TurnConflict("The Codex conversation changed. Reopen it before continuing.")
    elif previous_turn_id or previous_thread_id:
        raise TurnConflict("The first Codex message cannot resume another thread.")
    owner = connection.execute(
        "SELECT message_id FROM desktop_codex_threads WHERE thread_id = ?", (str(thread_id),)
    ).fetchone()
    if (owner["message_id"] if owner else None) != message_id:
        raise TurnConflict("The Codex thread does not match this turn.")


def save_turn(chat_id: UUID, turn_id: UUID, question: str, reply: str, model: str | None,
              attachments: list[dict] | None = None, project_id: UUID | None = None, *,
              reply_image: bytes | None = None, reply_image_ref: bytes | None = None,
              provider="openai", chat_connection="openai-api", mode="chat", effort: str | None = None,
              account_key: UUID | None = None, previous_turn_id: UUID | None = None,
              codex_thread_id: UUID | None = None, previous_codex_thread_id: UUID | None = None,
              workspace: Workspace = "chat"):
    plan = chat_connection == "chatgpt"
    codex = mode == "codex"
    if codex:
        api = workspace == "coding" and chat_connection == "openai-api" and account_key is None
        if not (plan or api) or provider != "openai" or not codex_thread_id:
            raise TurnConflict("Codex requires a supported OpenAI connection and a thread ID.")
        if effort is not None and workspace != "coding":
            raise TurnConflict("Codex intelligence levels require a Coding chat.")
    elif codex_thread_id or previous_codex_thread_id:
        raise TurnConflict("Only Codex chats can include a thread ID.")
    llama = chat_connection in LLAMA_CONNECTIONS
    image = None
    if reply_image_ref is not None:
        if not llama or reply_image is not None:
            raise TurnConflict("Image references require a local reply without an embedded image.")
        image = ("reply.ref", IMAGE_REFERENCE_MIME, reply_image_ref)
    elif reply_image is not None:
        image = ("reply.png", "image/png", reply_image)
    if image is not None and (workspace != "chat" or mode != "chat" or plan or account_key):
        raise TurnConflict("Reply images require an Ask Redstein API or local chat.")
    openai = provider == "openai" and chat_connection in ("chatgpt", "openai-api")
    if not (openai or (llama and provider == "llama.cpp")):
        raise TurnConflict("Choose a supported connection.")
    uncensored = chat_connection == "llama-cpp-uncensored"
    completed_only = plan or llama or codex or image is not None
    if plan and not account_key:
        raise TurnConflict("ChatGPT conversations require an account key.")
    if completed_only and (not reply.strip() or not model or not model.strip() or attachments):
        raise TurnConflict("This connection requires a completed text reply and a model without attachments.")
    with get_connection() as connection:
        connection.execute("BEGIN IMMEDIATE")
        chat = _workspace_chat(connection, chat_id, workspace)
        if chat is None and _deleted(connection, chat_id, workspace):
            raise ChatDeleted("This chat has been deleted.")
        if chat and chat["provider"] == "ollama":
            raise TurnConflict("This saved conversation is read-only. Start a new chat.")
        locked = is_local_only(connection, chat_id)
        if uncensored and not locked:
            raise TurnConflict("Mark the conversation as local only before using an Uncensored model.")
        if workspace == "coding" and not codex:
            if not llama:
                raise TurnConflict("Coding requires Codex or a local chat.")
            if locked != uncensored:
                raise TurnConflict("The local-only lock does not match this Coding connection.")
        if not llama and locked:
            raise TurnConflict("This conversation is local only.")
        switching = chat is not None and chat["connection"] != chat_connection
        if image is not None and switching and not llama:
            raise TurnConflict("Use the original chat connection to save this image.")
        if chat and llama != (chat["provider"] == "llama.cpp"):
            raise TurnConflict("Start a new chat to switch to or from a library model.")
        if llama and chat:
            bound_model, _ = _llama_history(connection, chat, _exchanges(connection, chat["id"]))
            if workspace == "coding" and model != bound_model:
                raise TurnConflict("Start a new chat to use a different library model.")
        if llama and workspace == "chat" and not locked:
            _mark_local_only(connection, chat_id, workspace)
        if switching and workspace == "coding":
            raise TurnConflict("Start a new Coding chat to change connections.")
        if switching and codex:
            raise TurnConflict("Start a new chat to switch OpenAI connections.")
        bound_account = chat["desktop_account_key"] if chat else None
        if chat and chat["connection"] == "chatgpt" and not bound_account:
            raise TurnConflict("Link the ChatGPT account before continuing.")
        if not plan and account_key and not bound_account:
            raise TurnConflict("This chat is not linked to a ChatGPT account.")
        if bound_account and bound_account != str(account_key):
            raise TurnConflict("This chat is not linked to the selected ChatGPT account.")
        if chat is None or workspace == "coding":
            destination = _chat_project(connection, project_id, workspace, chat)
        if chat is None:
            title = _short_title(question, whole_words=completed_only)
            chat = connection.execute(
                """INSERT INTO conversations(desktop_id, title, title_pending, project_id,
                                             desktop_provider, desktop_connection, desktop_mode, desktop_account_key,
                                             desktop_workspace)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id""",
                (str(chat_id), title, not completed_only, destination,
                 provider, chat_connection, mode, str(account_key) if plan else None, workspace),
            ).fetchone()
        elif chat["mode"] != mode:
            raise TurnConflict("The connection does not match the saved chat.")

        identifiers = (chat["id"], str(turn_id))
        saved = {row["role"]: row for row in connection.execute(
            "SELECT id, role, content, desktop_model, desktop_effort, turn_connection FROM messages WHERE conversation_id = ? AND desktop_turn_id = ?",
            identifiers,
        )}
        user = saved.get("user")
        if user and (switching or user["turn_connection"] not in (None, chat_connection)):
            raise TurnConflict("This turn belongs to a different connection.")
        if codex:
            _check_codex_turn(connection, chat["id"], user["id"] if user else None,
                              codex_thread_id, previous_turn_id, previous_codex_thread_id,
                              required_model=None if workspace == "coding" else model)
        elif not user and (completed_only or switching or previous_turn_id):
            _check_previous_turn(connection, chat["id"], previous_turn_id)
        if switching and plan:
            _check_chatgpt_history(connection, chat["id"])
        if switching:
            connection.execute(
                """UPDATE conversations SET desktop_provider = ?, desktop_connection = ?, title_pending = 0,
                          desktop_account_key = COALESCE(desktop_account_key, ?) WHERE id = ?""",
                (provider, chat_connection, str(account_key) if plan else None, chat["id"]),
            )
        if user and user["content"] != question:
            raise TurnConflict("This turn already contains a different question.")
        if saved and attachments is not None and _files(connection, identifiers) != attachments:
            raise TurnConflict("This turn already contains different attachments.")
        old_reply = saved["assistant"]["content"] if "assistant" in saved else ""
        if user and completed_only:
            if old_reply != reply or user["desktop_model"] != model or user["desktop_effort"] != effort:
                raise TurnConflict("This turn is already complete.")
        if "assistant" in saved:
            saved_image = connection.execute(
                "SELECT name, mime, data FROM desktop_attachments WHERE message_id = ? AND position = 0",
                (saved["assistant"]["id"],),
            ).fetchone()
            if (tuple(saved_image) if saved_image else None) != image:
                raise TurnConflict("This turn already has a different reply image.")
        if user and effort and effort != user["desktop_effort"] and reply and reply.startswith(old_reply):
            connection.execute(
                "UPDATE messages SET desktop_effort = ? WHERE conversation_id = ? AND desktop_turn_id = ? AND role = 'user'",
                (effort, *identifiers),
            )
        if saved and old_reply.startswith(reply):
            return _saved_turn(connection, identifiers)
        if not reply.startswith(old_reply):
            raise TurnConflict("This turn already contains a different reply.")

        if "user" not in saved:
            if not reply:
                plan_history(_context_history(connection, chat["id"]), question)
            message_id = connection.execute(
                """INSERT INTO messages(conversation_id, desktop_turn_id, role, content, desktop_model,
                                        desktop_context_checked, desktop_effort, turn_connection)
                   VALUES (?, ?, 'user', ?, ?, ?, ?, ?)""",
                (*identifiers, question, model, not reply, effort, chat_connection),
            ).lastrowid
            if codex:
                connection.execute(
                    "INSERT INTO desktop_codex_threads(message_id, thread_id) VALUES (?, ?)",
                    (message_id, str(codex_thread_id)),
                )
            if attachments:
                _store_files(connection, message_id, attachments)
        if reply:
            if "assistant" in saved:
                connection.execute(
                    "UPDATE messages SET content = ? WHERE conversation_id = ? AND desktop_turn_id = ? AND role = 'assistant'",
                    (reply, *identifiers),
                )
            else:
                assistant_id = connection.execute(
                    "INSERT INTO messages(conversation_id, desktop_turn_id, role, content) VALUES (?, ?, 'assistant', ?)",
                    (*identifiers, reply),
                ).lastrowid
                if image is not None:
                    connection.execute(
                        """INSERT INTO desktop_attachments(message_id, position, name, mime, data)
                           VALUES (?, 0, ?, ?, ?)""",
                        (assistant_id, *image),
                    )
        if image is not None:
            connection.execute("UPDATE conversations SET title_pending = 0 WHERE id = ?", (chat["id"],))
        connection.execute(
            "UPDATE conversations SET updated_at = ? WHERE id = ?",
            (datetime.now(timezone.utc).isoformat(), chat["id"]),
        )
        return _saved_turn(connection, identifiers)


def claim_title(chat_id: UUID, turn_id: UUID, *, workspace: Workspace = "chat"):
    with get_connection() as connection:
        connection.execute("BEGIN IMMEDIATE")
        chat = connection.execute(
            """SELECT id, title, title_pending, desktop_provider, desktop_connection FROM conversations
               WHERE desktop_id = ? AND desktop_workspace = ?""", (str(chat_id), workspace)
        ).fetchone()
        if chat is None:
            raise ChatNotFound("This chat could not be found.")
        if (chat["desktop_provider"] != "openai" or chat["desktop_connection"] != "openai-api"
                or not chat["title_pending"] or is_local_only(connection, chat_id)):
            return chat["title"], None
        messages = dict(connection.execute(
            "SELECT role, substr(content, 1, 1500) FROM messages WHERE conversation_id = ? AND desktop_turn_id = ?",
            (chat["id"], str(turn_id)),
        ))
        if not messages.get("assistant", "").strip() or not messages.get("user", "").strip():
            return chat["title"], None
        connection.execute("UPDATE conversations SET title_pending = 0 WHERE id = ?", (chat["id"],))
    return chat["title"], messages


def update_title(chat_id: UUID, title: str, *, workspace: Workspace = "chat"):
    with get_connection() as connection:
        row = connection.execute(
            """UPDATE conversations SET title = CASE WHEN manual_title THEN title ELSE ? END
               WHERE desktop_id = ? AND desktop_workspace = ? RETURNING title""", (title, str(chat_id), workspace)
        ).fetchone()
        return row["title"] if row else None


def active_history(chat_id: UUID, turn_id: UUID, question: str, model: str,
                   account_key: UUID | None = None) -> list[dict[str, str]]:
    with get_connection() as connection:
        connection.execute("BEGIN")
        current = connection.execute(
            """SELECT m.id, m.conversation_id, m.content, m.desktop_model, c.desktop_account_key FROM messages m
               JOIN conversations c ON c.id = m.conversation_id
               WHERE c.desktop_id = ? AND c.desktop_workspace = 'chat' AND m.desktop_turn_id = ? AND m.role = 'user'
                 AND c.desktop_provider = 'openai' AND c.desktop_connection = 'openai-api' AND c.desktop_mode = 'chat'
                 AND COALESCE(m.turn_connection, 'openai-api') = 'openai-api'
                 AND c.desktop_id NOT IN (SELECT chat_id FROM desktop_local_only)""",
            (str(chat_id), str(turn_id)),
        ).fetchone()
        if current is None:
            raise ChatNotFound("This message could not be found in the selected chat.")
        if current["desktop_account_key"] and current["desktop_account_key"] != str(account_key):
            raise TurnConflict("This chat is not linked to the selected ChatGPT account.")
        if question != current["content"]:
            raise TurnConflict("The question does not match the saved message.")
        if current["desktop_model"] is not None and model != current["desktop_model"]:
            raise TurnConflict("The selected model does not match the saved message.")

        return _context_history(connection, current["conversation_id"], current["id"])


def get_summary(chat_id: UUID, input_hash: str) -> str | None:
    with get_connection() as connection:
        saved = connection.execute(
            """SELECT s.summary FROM desktop_chat_summaries s
               JOIN conversations c ON c.desktop_id = s.chat_id
               WHERE s.chat_id = ? AND s.input_hash = ? AND c.desktop_workspace = 'chat'
               AND s.chat_id NOT IN (SELECT chat_id FROM desktop_local_only)""",
            (str(chat_id), input_hash),
        ).fetchone()
    return saved["summary"] if saved else None


def save_summary(chat_id: UUID, input_hash: str, summary: str):
    with get_connection() as connection:
        connection.execute(
            """INSERT OR IGNORE INTO desktop_chat_summaries(chat_id, input_hash, summary)
               SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM conversations WHERE desktop_id = ? AND desktop_workspace = 'chat'
                   AND desktop_id NOT IN (SELECT chat_id FROM desktop_local_only))""",
            (str(chat_id), input_hash, summary, str(chat_id)),
        )
