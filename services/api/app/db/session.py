import sqlite3

from app.core.config import DB_PATH, SQLITE_DIR


def get_connection():
    # Ensure the local SQLite folder exists before opening the database file.
    SQLITE_DIR.mkdir(parents=True, exist_ok=True)

    connection = sqlite3.connect(DB_PATH)

    # Let rows be accessed by column name, e.g. row["title"].
    connection.row_factory = sqlite3.Row

    return connection


def init_db():
    # Create local tables on startup so new users do not need a committed DB file.
    with get_connection() as connection:
        connection.execute("BEGIN IMMEDIATE")
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS provider_credentials (
                provider TEXT PRIMARY KEY NOT NULL,
                encrypted_key BLOB NOT NULL,
                key_suffix TEXT NOT NULL,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS memories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS conversations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                conversation_id INTEGER NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (conversation_id) REFERENCES conversations (id)
            )
            """
        )
        if connection.execute("PRAGMA user_version").fetchone()[0] < 1:
            connection.execute("ALTER TABLE conversations ADD COLUMN desktop_id TEXT")
            connection.execute("ALTER TABLE messages ADD COLUMN desktop_turn_id TEXT")
            connection.execute(
                "CREATE UNIQUE INDEX desktop_chat_id ON conversations(desktop_id)"
                " WHERE desktop_id IS NOT NULL"
            )
            connection.execute(
                "CREATE UNIQUE INDEX desktop_turn_role ON messages(conversation_id, desktop_turn_id, role)"
                " WHERE desktop_turn_id IS NOT NULL"
            )
            connection.execute("PRAGMA user_version = 1")
        if connection.execute("PRAGMA user_version").fetchone()[0] < 2:
            connection.execute("ALTER TABLE conversations ADD COLUMN title_pending INTEGER NOT NULL DEFAULT 0")
            connection.execute("PRAGMA user_version = 2")
        if connection.execute("PRAGMA user_version").fetchone()[0] < 3:
            connection.execute("ALTER TABLE messages ADD COLUMN desktop_model TEXT")
            connection.execute("PRAGMA user_version = 3")
        if connection.execute("PRAGMA user_version").fetchone()[0] < 4:
            connection.execute("ALTER TABLE conversations ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0")
            connection.execute("ALTER TABLE conversations ADD COLUMN archived INTEGER NOT NULL DEFAULT 0")
            connection.execute("ALTER TABLE conversations ADD COLUMN manual_title INTEGER NOT NULL DEFAULT 0")
            connection.execute("PRAGMA user_version = 4")
        if connection.execute("PRAGMA user_version").fetchone()[0] < 5:
            connection.execute(
                """CREATE TABLE desktop_projects (
                    id TEXT PRIMARY KEY NOT NULL,
                    name TEXT NOT NULL,
                    name_key TEXT UNIQUE NOT NULL
                )"""
            )
            connection.execute("ALTER TABLE conversations ADD COLUMN project_id TEXT REFERENCES desktop_projects(id)")
            connection.execute("PRAGMA user_version = 5")
        if connection.execute("PRAGMA user_version").fetchone()[0] < 6:
            connection.execute("ALTER TABLE desktop_projects ADD COLUMN instructions TEXT NOT NULL DEFAULT ''")
            connection.execute(
                """CREATE TABLE desktop_project_files (
                    id TEXT PRIMARY KEY NOT NULL,
                    project_id TEXT NOT NULL REFERENCES desktop_projects(id),
                    name TEXT NOT NULL,
                    mime TEXT NOT NULL,
                    data BLOB NOT NULL
                )"""
            )
            connection.execute("CREATE INDEX project_file_owner ON desktop_project_files(project_id)")
            connection.execute("PRAGMA user_version = 6")
        if connection.execute("PRAGMA user_version").fetchone()[0] < 7:
            connection.execute(
                """CREATE TABLE desktop_documents (
                    id TEXT PRIMARY KEY NOT NULL,
                    project_id TEXT NOT NULL REFERENCES desktop_projects(id),
                    title TEXT NOT NULL,
                    content TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    version INTEGER NOT NULL DEFAULT 1
                )"""
            )
            connection.execute("CREATE INDEX document_owner ON desktop_documents(project_id, updated_at)")
            connection.execute("PRAGMA user_version = 7")
        if connection.execute("PRAGMA user_version").fetchone()[0] < 8:
            connection.execute("ALTER TABLE messages ADD COLUMN desktop_context_checked INTEGER NOT NULL DEFAULT 0")
            connection.execute("PRAGMA user_version = 8")
        if connection.execute("PRAGMA user_version").fetchone()[0] < 9:
            connection.execute("ALTER TABLE conversations ADD COLUMN desktop_provider TEXT")
            connection.execute("ALTER TABLE conversations ADD COLUMN desktop_connection TEXT")
            connection.execute("ALTER TABLE conversations ADD COLUMN desktop_mode TEXT")
            connection.execute("ALTER TABLE messages ADD COLUMN desktop_effort TEXT")
            connection.execute(
                """UPDATE conversations SET desktop_provider = 'openai', desktop_connection = 'openai-api',
                          desktop_mode = 'chat' WHERE desktop_id IS NOT NULL"""
            )
            connection.execute("PRAGMA user_version = 9")
        if connection.execute("PRAGMA user_version").fetchone()[0] < 10:
            connection.execute("ALTER TABLE conversations ADD COLUMN desktop_account_key TEXT")
            connection.execute("PRAGMA user_version = 10")
        if connection.execute("PRAGMA user_version").fetchone()[0] < 11:
            connection.execute("ALTER TABLE messages ADD COLUMN turn_connection TEXT")
            connection.execute(
                """UPDATE messages SET turn_connection = (
                       SELECT desktop_connection FROM conversations WHERE id = messages.conversation_id
                   ) WHERE role = 'user' AND desktop_turn_id IS NOT NULL"""
            )
            connection.execute("CREATE TABLE desktop_local_only (chat_id TEXT PRIMARY KEY NOT NULL)")
            connection.execute(
                """INSERT INTO desktop_local_only(chat_id)
                   SELECT desktop_id FROM conversations WHERE desktop_connection = 'ollama-uncensored'"""
            )
            connection.execute("PRAGMA user_version = 11")
        if connection.execute("PRAGMA user_version").fetchone()[0] < 12:
            connection.execute(
                """ALTER TABLE conversations ADD COLUMN desktop_workspace TEXT
                   CHECK (desktop_workspace IS NULL OR
                          (desktop_id IS NOT NULL AND desktop_workspace IN ('chat', 'coding')))"""
            )
            connection.execute(
                "UPDATE conversations SET desktop_workspace = 'chat' WHERE desktop_id IS NOT NULL"
            )
            connection.execute(
                """CREATE TABLE desktop_projects_v12 (
                    id TEXT PRIMARY KEY NOT NULL,
                    name TEXT NOT NULL,
                    name_key TEXT NOT NULL,
                    instructions TEXT NOT NULL DEFAULT '',
                    workspace TEXT NOT NULL DEFAULT 'chat' CHECK (workspace IN ('chat', 'coding')),
                    UNIQUE (workspace, name_key)
                )"""
            )
            connection.execute(
                """INSERT INTO desktop_projects_v12 (id, name, name_key, instructions)
                   SELECT id, name, name_key, instructions FROM desktop_projects"""
            )
            connection.execute("DROP TABLE desktop_projects")
            connection.execute("ALTER TABLE desktop_projects_v12 RENAME TO desktop_projects")
            connection.execute("PRAGMA user_version = 12")
        connection.execute("CREATE TABLE IF NOT EXISTS deleted_desktop_chats (chat_id TEXT PRIMARY KEY)")
        if connection.execute("PRAGMA user_version").fetchone()[0] < 13:
            connection.execute(
                """ALTER TABLE deleted_desktop_chats ADD COLUMN workspace TEXT NOT NULL DEFAULT 'chat'
                   CHECK (workspace IN ('chat', 'coding'))"""
            )
            connection.execute("PRAGMA user_version = 13")
        if connection.execute("PRAGMA user_version").fetchone()[0] < 14:
            connection.execute(
                """ALTER TABLE desktop_local_only ADD COLUMN workspace TEXT NOT NULL DEFAULT 'chat'
                   CHECK (workspace IN ('chat', 'coding'))"""
            )
            connection.execute("PRAGMA user_version = 14")
        if connection.execute("PRAGMA user_version").fetchone()[0] < 15:
            connection.execute(
                """CREATE TABLE IF NOT EXISTS desktop_profiles (
                    profile_id TEXT PRIMARY KEY NOT NULL,
                    full_name TEXT NOT NULL,
                    preferred_name TEXT NOT NULL,
                    birthday TEXT NOT NULL,
                    occupation TEXT NOT NULL,
                    country TEXT NOT NULL,
                    time_zone TEXT NOT NULL,
                    language TEXT NOT NULL,
                    about TEXT NOT NULL
                )"""
            )
            connection.execute("PRAGMA user_version = 15")
        connection.execute(
            "CREATE INDEX IF NOT EXISTS messages_by_conversation ON messages(conversation_id)"
        )
        connection.execute(
            """CREATE TABLE IF NOT EXISTS desktop_canvas_documents (
                id TEXT PRIMARY KEY NOT NULL,
                title TEXT NOT NULL,
                content TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                version INTEGER NOT NULL DEFAULT 1
            )"""
        )
        connection.execute(
            """CREATE TABLE IF NOT EXISTS coding_project_organization (
                project_id TEXT PRIMARY KEY NOT NULL REFERENCES desktop_projects(id) ON DELETE CASCADE,
                pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
                section TEXT,
                logo TEXT
            )"""
        )
        columns = {row["name"] for row in connection.execute("PRAGMA table_info(coding_project_organization)")}
        if "logo" not in columns:
            connection.execute("ALTER TABLE coding_project_organization ADD COLUMN logo TEXT")
        connection.execute(
            """CREATE TABLE IF NOT EXISTS coding_repository_trust (
                project_id TEXT PRIMARY KEY NOT NULL REFERENCES desktop_projects(id) ON DELETE CASCADE,
                permission TEXT NOT NULL
            )"""
        )
        columns = {row["name"] for row in connection.execute("PRAGMA table_info(desktop_repositories)")}
        single_folder = columns == {"project_id", "path"}
        if single_folder:
            connection.execute("ALTER TABLE desktop_repositories RENAME TO desktop_repositories_old")
        connection.execute(
            """CREATE TABLE IF NOT EXISTS desktop_repositories (
                project_id TEXT NOT NULL REFERENCES desktop_projects(id) ON DELETE CASCADE,
                position INTEGER NOT NULL,
                path TEXT NOT NULL,
                PRIMARY KEY (project_id, position)
            )"""
        )
        if single_folder:
            connection.execute(
                """INSERT INTO desktop_repositories (project_id, position, path)
                   SELECT project_id, 0, path FROM desktop_repositories_old"""
            )
            connection.execute("DROP TABLE desktop_repositories_old")
        connection.execute(
            """CREATE TABLE IF NOT EXISTS desktop_llama_continuations (
                conversation_id INTEGER PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,
                model TEXT NOT NULL,
                inherited_through TEXT NOT NULL,
                source_model TEXT NOT NULL,
                local_only INTEGER NOT NULL CHECK (local_only IN (0, 1))
            )"""
        )
        connection.execute(
            """CREATE TABLE IF NOT EXISTS desktop_codex_threads (
                message_id INTEGER PRIMARY KEY REFERENCES messages(id),
                thread_id TEXT NOT NULL UNIQUE
            )"""
        )
        connection.execute(
            """CREATE TABLE IF NOT EXISTS desktop_attachments (
                message_id INTEGER NOT NULL REFERENCES messages(id),
                position INTEGER NOT NULL,
                name TEXT NOT NULL,
                mime TEXT NOT NULL,
                data BLOB NOT NULL,
                PRIMARY KEY (message_id, position)
            )"""
        )
        connection.execute(
            """CREATE TABLE IF NOT EXISTS desktop_chat_summaries (
                chat_id TEXT NOT NULL,
                input_hash TEXT NOT NULL,
                summary TEXT NOT NULL,
                PRIMARY KEY (chat_id, input_hash)
            )"""
        )
