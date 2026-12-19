import sqlite3
import unittest
from contextlib import closing
from unittest.mock import patch

from app.db import session
from migration_fixture import remove_deleted_chat_workspace, remove_workspaces


class WorkspaceMigrationTests(unittest.TestCase):
    def setUp(self):
        self.db = self.enterContext(closing(sqlite3.connect(":memory:")))
        self.db.row_factory = sqlite3.Row
        self.enterContext(patch.object(session, "get_connection", return_value=self.db))
        session.init_db()

    def test_upgrade_preserves_projects_browser_and_codex_history(self):
        db = self.db
        with db:
            remove_workspaces(db)
            db.execute("PRAGMA user_version = 11")
            db.execute("INSERT INTO desktop_projects VALUES ('p', 'Plan', 'plan', 'Be brief')")
            db.execute("INSERT INTO desktop_project_files VALUES ('f', 'p', 'a.txt', 'text/plain', X'61')")
            db.execute("INSERT INTO desktop_documents VALUES ('d', 'p', 'Draft', 'Notes', '2026-01-01', 3)")
            db.execute("INSERT INTO conversations(id, title) VALUES (1, 'Browser')")
            db.execute(
                """INSERT INTO conversations(id, title, desktop_id, project_id, desktop_provider,
                                             desktop_connection, desktop_mode, desktop_account_key)
                   VALUES (2, 'Legacy', 'old', 'p', 'openai', 'chatgpt', 'codex', 'account'),
                          (3, 'Other', 'other', NULL, 'openai', 'openai-api', 'chat', NULL)"""
            )
            db.execute(
                """INSERT INTO messages(id, conversation_id, role, content, desktop_turn_id, desktop_model)
                   VALUES (1, 1, 'user', 'Browser question', NULL, NULL),
                          (2, 2, 'user', 'Question', 'turn', 'model'),
                          (3, 2, 'assistant', 'Answer', 'turn', 'model')"""
            )
            db.execute("INSERT INTO desktop_codex_threads VALUES (2, 'thread')")

        tables = ("desktop_projects", "desktop_project_files", "desktop_documents",
                  "conversations", "messages", "desktop_codex_threads")
        before = {table: [dict(row) for row in db.execute(f"SELECT * FROM {table} ORDER BY rowid")]
                  for table in tables}
        session.init_db()
        self.assertEqual(db.execute("PRAGMA user_version").fetchone()[0], 14)
        for table, rows in before.items():
            columns = ", ".join(rows[0])
            actual = db.execute(f"SELECT {columns} FROM {table} ORDER BY rowid")
            self.assertEqual([dict(row) for row in actual], rows, table)
        self.assertEqual(db.execute("SELECT workspace FROM desktop_projects").fetchone()[0], "chat")
        scopes = db.execute("SELECT desktop_workspace FROM conversations ORDER BY id")
        self.assertEqual([row[0] for row in scopes], [None, "chat", "chat"])
        self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])

    def test_local_only_lock_ownership_survives_upgrade_and_restart(self):
        with self.db:
            self.db.execute("ALTER TABLE desktop_local_only DROP COLUMN workspace")
            self.db.execute("PRAGMA user_version = 13")
            self.db.execute("INSERT INTO desktop_local_only(chat_id) VALUES ('legacy')")
        session.init_db()
        with self.db:
            self.db.execute("INSERT INTO desktop_local_only(chat_id, workspace) VALUES ('new', 'coding')")
        session.init_db()
        rows = self.db.execute("SELECT chat_id, workspace FROM desktop_local_only ORDER BY chat_id")
        self.assertEqual([tuple(row) for row in rows], [("legacy", "chat"), ("new", "coding")])

    def test_deleted_chat_ownership_survives_upgrade_and_restart(self):
        db = self.db
        with db:
            remove_deleted_chat_workspace(db)
            db.execute("PRAGMA user_version = 12")
            db.execute("INSERT INTO deleted_desktop_chats(chat_id) VALUES ('legacy')")
        session.init_db()
        with db:
            db.execute("INSERT INTO deleted_desktop_chats(chat_id, workspace) VALUES ('new', 'coding')")
        session.init_db()
        rows = db.execute("SELECT chat_id, workspace FROM deleted_desktop_chats ORDER BY chat_id")
        self.assertEqual([tuple(row) for row in rows], [("legacy", "chat"), ("new", "coding")])

    def test_failed_upgrade_restores_version_eleven_and_can_retry(self):
        db = self.db
        with db:
            remove_workspaces(db)
            db.execute("PRAGMA user_version = 11")
            db.execute("INSERT INTO desktop_projects VALUES ('p', 'Plan', 'plan', 'Keep me')")

        def prevent_rename(action, database, table, *args):
            if action == sqlite3.SQLITE_ALTER_TABLE and table == "desktop_projects_v12":
                return sqlite3.SQLITE_DENY
            return sqlite3.SQLITE_OK

        db.set_authorizer(prevent_rename)
        try:
            with self.assertRaises(sqlite3.DatabaseError):
                session.init_db()
        finally:
            db.set_authorizer(None)
        self.assertEqual(db.execute("PRAGMA user_version").fetchone()[0], 11)
        self.assertEqual(db.execute("SELECT instructions FROM desktop_projects").fetchone()[0], "Keep me")
        session.init_db()
        self.assertEqual(db.execute("SELECT workspace FROM desktop_projects").fetchone()[0], "chat")

    def test_project_names_are_unique_per_workspace_across_restarts(self):
        db = self.db
        with db:
            db.execute("INSERT INTO desktop_projects(id, name, name_key) VALUES ('p', 'Plan', 'plan')")
            db.execute("INSERT INTO desktop_projects(id, name, name_key, workspace) VALUES ('c', 'PLAN', 'plan', 'coding')")
            db.execute("INSERT INTO conversations(title, desktop_id, desktop_workspace) VALUES ('Code', 'c', 'coding')")
        session.init_db()
        self.assertEqual(db.execute("SELECT desktop_workspace FROM conversations").fetchone()[0], "coding")
        for scope in ("chat", "coding"):
            with self.subTest(scope=scope), self.assertRaises(sqlite3.IntegrityError):
                db.execute("INSERT INTO desktop_projects(id, name, name_key, workspace) VALUES ('x', 'plan', 'plan', ?)",
                           (scope,))

    def test_invalid_workspace_assignments_are_rejected(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO deleted_desktop_chats(chat_id, workspace) VALUES ('x', 'other')")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO conversations(title, desktop_workspace) VALUES ('Browser', 'chat')")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO desktop_projects(id, name, name_key, workspace) VALUES ('p', 'P', 'p', 'other')")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO conversations(title, desktop_id, desktop_workspace) VALUES ('X', 'x', 'other')")
