import sqlite3
import unittest
from contextlib import closing
from unittest.mock import patch
from uuid import uuid4

from app.db import conversation_repository as chats, session
from migration_fixture import seed_history


class ChatListTests(unittest.TestCase):
    def setUp(self):
        self.db = self.enterContext(closing(sqlite3.connect(":memory:")))
        self.db.row_factory = sqlite3.Row
        for module in (session, chats):
            self.enterContext(patch.object(module, "get_connection", return_value=self.db))
        session.init_db()

    def test_fresh_database_looks_up_messages_by_conversation(self):
        chats.save_turn(uuid4(), uuid4(), "Hello", "Hi", str(uuid4()),
                        provider="llama.cpp", chat_connection="llama-cpp")
        statements = []
        self.db.set_trace_callback(statements.append)
        try:
            chats.list_chats()
        finally:
            self.db.set_trace_callback(None)
        query, = statements
        plan = self.db.execute("EXPLAIN QUERY PLAN " + query)
        details = "\n".join(row["detail"] for row in plan)
        self.assertIn("SEARCH messages USING INDEX messages_by_conversation", details)
        self.assertNotIn("SCAN messages", details)

    def test_startup_indexes_existing_version_14_without_changing_chat_lists(self):
        project = uuid4()
        with self.db:
            self.db.execute("DROP INDEX messages_by_conversation")
            self.db.execute("INSERT INTO conversations(title) VALUES ('Browser')")
            self.db.execute(
                """INSERT INTO desktop_projects(id, name, name_key, workspace)
                   VALUES (?, 'Work', 'work', 'coding')""", (str(project),)
            )

        local, first, latest = uuid4(), uuid4(), str(uuid4())
        chats.save_turn(local, first, "First", "One", str(uuid4()),
                        provider="llama.cpp", chat_connection="llama-cpp")
        chats.save_turn(local, uuid4(), "Next", "Two", latest, provider="llama.cpp",
                        chat_connection="llama-cpp-uncensored", previous_turn_id=first)
        api, legacy = uuid4(), uuid4()
        chats.save_turn(api, uuid4(), "Hello", "Hi", "gpt-6-luna")
        seed_history(self.db, str(legacy), [("old", "ollama", "tiny:latest")])
        coding, turn, thread = uuid4(), uuid4(), uuid4()
        chats.save_turn(coding, turn, "Plan", "One", "gpt-6-luna", project_id=project,
                        mode="codex", workspace="coding", codex_thread_id=thread)
        chats.save_turn(coding, uuid4(), "Next", "Two", "gpt-6-sol", project_id=project,
                        mode="codex", workspace="coding", codex_thread_id=uuid4(),
                        previous_turn_id=turn, previous_codex_thread_id=thread)
        with self.db:
            self.db.execute("UPDATE conversations SET updated_at = '2026-01-01'")
            self.db.execute("UPDATE conversations SET updated_at = '2026-01-02' WHERE desktop_id = ?", (str(local),))

        ask = chats.list_chats()
        code = chats.list_chats(workspace="coding")
        self.assertEqual([(row["id"], row.get("model")) for row in ask],
                         [(str(local), latest), (str(legacy), None), (str(api), None)])
        self.assertEqual([(row["id"], row["model"]) for row in code], [(str(coding), "gpt-6-sol")])

        for _ in range(2):
            session.init_db()
            columns = self.db.execute("PRAGMA index_info(messages_by_conversation)")
            self.assertEqual([row["name"] for row in columns], ["conversation_id"])
            self.assertEqual(self.db.execute("PRAGMA user_version").fetchone()[0], 14)
            self.assertEqual(chats.list_chats(), ask)
            self.assertEqual(chats.list_chats(workspace="coding"), code)
