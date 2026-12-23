def remove_deleted_chat_workspace(db):
    db.execute("ALTER TABLE desktop_local_only DROP COLUMN workspace")
    db.execute("ALTER TABLE deleted_desktop_chats DROP COLUMN workspace")


def remove_workspaces(db):
    remove_deleted_chat_workspace(db)
    db.execute("ALTER TABLE conversations DROP COLUMN desktop_workspace")
    db.execute(
        """CREATE TABLE desktop_projects_v11 (
            id TEXT PRIMARY KEY NOT NULL,
            name TEXT NOT NULL,
            name_key TEXT UNIQUE NOT NULL,
            instructions TEXT NOT NULL DEFAULT ''
        )"""
    )
    db.execute(
        """INSERT INTO desktop_projects_v11 (id, name, name_key, instructions)
           SELECT id, name, name_key, instructions FROM desktop_projects"""
    )
    db.execute("DROP TABLE desktop_projects")
    db.execute("ALTER TABLE desktop_projects_v11 RENAME TO desktop_projects")


def remove_turn_routing(db):
    remove_workspaces(db)
    db.execute("ALTER TABLE messages DROP COLUMN turn_connection")
    db.execute("DROP TABLE desktop_local_only")


def remove_desktop_routing(db):
    remove_turn_routing(db)
    db.execute("ALTER TABLE conversations DROP COLUMN desktop_account_key")
    db.execute("ALTER TABLE conversations DROP COLUMN desktop_provider")
    db.execute("ALTER TABLE conversations DROP COLUMN desktop_connection")
    db.execute("ALTER TABLE conversations DROP COLUMN desktop_mode")
    db.execute("ALTER TABLE messages DROP COLUMN desktop_effort")


def seed_history(db, chat_id, turns, *, workspace="chat", project=None, locked=False, account=None, continuation=None):
    last_id, connection, model = turns[-1]
    provider = "ollama" if connection.startswith("ollama") else "openai"
    if continuation:
        provider = "llama.cpp"
        connection = connection.replace("ollama", "llama-cpp")
    with db:
        conversation = db.execute(
            """INSERT INTO conversations(desktop_id, title, project_id, desktop_provider, desktop_connection,
                                         desktop_mode, desktop_workspace, desktop_account_key)
               VALUES (?, 'Legacy', ?, ?, ?, 'chat', ?, ?)""",
            (chat_id, project, provider, connection, workspace, account),
        ).lastrowid
        for turn, route, tag in turns:
            db.executemany(
                """INSERT INTO messages(conversation_id, desktop_turn_id, role, content, desktop_model,
                                        turn_connection, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, '2026-01-01 00:00:00')""",
                [(conversation, turn, "user", "Plan", tag, route),
                 (conversation, turn, "assistant", "Reply", None, None)],
            )
        if locked:
            db.execute("INSERT INTO desktop_local_only(chat_id, workspace) VALUES (?, ?)", (chat_id, workspace))
        if continuation:
            db.execute(
                """INSERT INTO desktop_llama_continuations(conversation_id, model, inherited_through,
                                                            source_model, local_only)
                   VALUES (?, ?, ?, ?, ?)""", (conversation, continuation, last_id, model, locked),
            )
