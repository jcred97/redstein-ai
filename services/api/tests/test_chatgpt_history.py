import unittest
from contextlib import closing, contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import ask, desktop_chats, desktop_projects
from app.db import conversation_repository, project_repository, session
from migration_fixture import remove_desktop_routing


class ChatGPTHistoryTests(unittest.TestCase):
    def setUp(self):
        folder = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch.object(session, "SQLITE_DIR", folder))
        self.enterContext(patch.object(session, "DB_PATH", folder / "test.db"))
        connect = session.get_connection

        @contextmanager
        def temporary_connection():
            with closing(connect()) as db, db:
                yield db

        for module in (session, conversation_repository, project_repository):
            self.enterContext(patch.object(module, "get_connection", temporary_connection))
        session.init_db()
        app = FastAPI()
        for router in (ask.router, desktop_chats.router, desktop_projects.router):
            app.include_router(router)
        self.client = self.enterContext(TestClient(app))
        self.chats = "/api/desktop/chats"
        self.chat_id, self.turn_id = str(uuid4()), str(uuid4())
        self.chat = f"{self.chats}/{self.chat_id}"
        self.turn = f"{self.chat}/turns/{self.turn_id}"
        self.plan = self.turn + "/chatgpt"
        self.body = {"model": "gpt-6.2-sol", "question": "Plan", "reply": "Reply"}
        self.message = {**self.body, "effort": "medium", "connection": "chatgpt"}

    def test_shared_history_survives_migration_and_restart(self):
        legacy = f"{self.chats}/{uuid4()}"
        self.assertEqual(self.client.put(f"{legacy}/turns/{uuid4()}", json=self.body).status_code, 200)
        with session.get_connection() as db:
            remove_desktop_routing(db)
            db.execute("PRAGMA user_version = 8")
        session.init_db()
        project = self.client.post("/api/desktop/projects", json={"name": "Test"}).json()["id"]
        message = {**self.message, "projectId": project}
        saved = self.client.put(self.plan, json=message).json()
        self.assertFalse(saved["needs_title"])
        self.assertEqual(saved["connection"], "chatgpt")
        self.assertEqual(saved["projectId"], project)
        self.assertEqual(self.client.put(self.plan, json=message).json(), saved)
        session.init_db()
        summaries = self.client.get(self.chats).json()["chats"]
        self.assertCountEqual([chat["connection"] for chat in summaries], ["chatgpt", "openai-api"])
        self.assertEqual(self.client.patch(self.chat, json={"pinned": True}).json()["connection"], "chatgpt")
        for path, connection in [(self.chat, "chatgpt"), (legacy, "openai-api")]:
            loaded = self.client.get(path).json()
            self.assertEqual((loaded["provider"], loaded["connection"], loaded["mode"]), ("openai", connection, "chat"))
            turn, = loaded["exchanges"]
            self.assertEqual(turn["model"], self.body["model"])
            self.assertEqual(turn["reply"], self.body["reply"])
            self.assertEqual(turn.get("effort"), "medium" if connection == "chatgpt" else None)

    def test_plan_turn_cannot_use_key_routes_or_change_connection(self):
        self.assertEqual(self.client.put(self.plan, json=self.message).status_code, 200)
        self.assertEqual(self.client.put(self.turn, json=self.body).status_code, 409)
        for change in [{"effort": "high"}, {"model": "another"}, {"reply": "Reply extended"}]:
            self.assertEqual(self.client.put(self.plan, json={**self.message, **change}).status_code, 409)
        request = {"question": "Plan", "model": self.body["model"]}
        with patch.object(desktop_chats, "read_openai_key") as title_key, patch.object(ask, "read_openai_key") as key:
            title = self.client.post(self.chat + "/title", json={"turn_id": self.turn_id})
            self.assertEqual(title.json(), {"title": "Plan"})
            self.assertEqual(self.client.post(self.turn + "/branch", json=request).status_code, 404)
            result = self.client.post("/api/ask", json={**request, "chat_id": self.chat_id, "turn_id": self.turn_id})
            self.assertEqual(result.status_code, 404)
            title_key.assert_not_called()
            key.assert_not_called()

    def test_invalid_plan_writes_leave_no_chat(self):
        self.assertEqual(self.client.put(self.turn, json=self.message).status_code, 400)
        self.assertEqual(self.client.put(self.plan, json=self.body).status_code, 400)
        for change in [{"model": ""}, {"reply": "  "}, {"mode": "codex"}, {"provider": "unknown"},
                       {"effort": "bogus"}, {"attachments": [{"name": "a.txt", "mime": "text/plain", "data": "YQ=="}]}]:
            result = self.client.put(self.plan, json={**self.message, **change})
            self.assertIn(result.status_code, (400, 409, 422))
        self.assertEqual(self.client.get(self.chats).json()["chats"], [])

    def test_api_retry_records_the_effort_used_for_the_reply(self):
        question = {**self.body, "reply": "", "effort": "low"}
        self.assertEqual(self.client.put(self.turn, json=question).status_code, 200)
        self.assertEqual(self.client.put(self.turn, json={**self.body, "effort": "high"}).status_code, 200)
        self.assertEqual(self.client.put(self.turn, json=question).status_code, 200)
        self.assertEqual(self.client.get(self.chat).json()["exchanges"][0]["effort"], "high")

    def test_branch_final_save_records_effort_after_checkpoint(self):
        self.assertEqual(self.client.put(self.turn, json=self.body).status_code, 200)
        self.assertEqual(self.client.put(self.plan, json=self.message).status_code, 409)
        branch = self.client.post(self.turn + "/branch", json={"question": "Plan", "model": self.body["model"]}).json()
        path = f"{self.chats}/{branch['id']}"
        turn = f"{path}/turns/{branch['exchanges'][-1]['id']}"
        for body in [{**self.body, "reply": "Re"}, {**self.body, "effort": "high"}, self.body]:
            self.assertEqual(self.client.put(turn, json=body).status_code, 200)
        self.assertEqual(self.client.get(path).json()["exchanges"][-1]["effort"], "high")
