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
        self.message = {**self.body, "effort": "medium", "connection": "chatgpt", "accountKey": str(uuid4())}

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
        self.assertNotIn("accountKey", saved)
        self.assertFalse(saved["needs_title"])
        self.assertEqual(saved["connection"], "chatgpt")
        self.assertEqual(saved["projectId"], project)
        self.assertEqual(self.client.put(self.plan, json=message).json(), saved)
        session.init_db()
        summaries = self.client.get(self.chats).json()["chats"]
        self.assertTrue(all("accountKey" not in chat for chat in summaries))
        self.assertCountEqual([chat["connection"] for chat in summaries], ["chatgpt", "openai-api"])
        self.assertEqual(self.client.patch(self.chat, json={"pinned": True}).json()["connection"], "chatgpt")
        for path, connection in [(self.chat, "chatgpt"), (legacy, "openai-api")]:
            loaded = self.client.get(path).json()
            if connection == "chatgpt":
                self.assertEqual(loaded["accountKey"], message["accountKey"])
            else:
                self.assertNotIn("accountKey", loaded)
            self.assertEqual((loaded["provider"], loaded["connection"], loaded["mode"]), ("openai", connection, "chat"))
            turn, = loaded["exchanges"]
            self.assertEqual(turn["model"], self.body["model"])
            self.assertEqual(turn["reply"], self.body["reply"])
            self.assertEqual(turn.get("effort"), "medium" if connection == "chatgpt" else None)

    def test_local_plan_title_prefers_whole_words_within_sixty_characters(self):
        cases = [
            ("  Plan\n\t  a trip  ", "Plan a trip"),
            ("🗺" * 60, "🗺" * 60),
            ("🗺" * 61, "🗺" * 59 + "…"),
            ("A" * 58 + " trip", "A" * 58 + "…"),
            ("A" * 54 + " trip now", "A" * 54 + " trip…"),
            ("A" * 54 + " travel plans", "A" * 54 + "…"),
        ]
        for question, expected in cases:
            with self.subTest(question=question):
                route = f"{self.chats}/{uuid4()}/turns/{uuid4()}/chatgpt"
                saved = self.client.put(route, json={**self.message, "question": question}).json()
                self.assertEqual(saved["title"], expected)
                self.assertFalse(saved["needs_title"])

        api = self.client.put(self.turn, json={**self.body, "question": "A" * 54 + " travel plans"}).json()
        self.assertEqual(api["title"], "A" * 54 + " trav…")
        self.assertTrue(api["needs_title"])

    def test_local_plan_title_survives_restart_follow_ups_and_manual_rename(self):
        first = {**self.message, "question": "Plan\n  a trip"}
        saved = self.client.put(self.plan, json=first).json()
        self.assertEqual(saved["title"], "Plan a trip")
        self.assertEqual(self.client.put(self.plan, json=first).json(), saved)
        session.init_db()
        self.assertEqual(self.client.get(self.chats).json()["chats"][0]["title"], "Plan a trip")
        second = f"{self.chat}/turns/{uuid4()}/chatgpt"
        follow_up = {**self.message, "question": "Continue", "previousTurnId": self.turn_id}
        self.assertEqual(self.client.put(second, json=follow_up).json()["title"], "Plan a trip")
        self.assertEqual(self.client.patch(self.chat, json={"title": "Cebu"}).status_code, 200)
        self.assertEqual(self.client.put(second, json=follow_up).json()["title"], "Cebu")
        session.init_db()
        self.assertEqual(self.client.get(self.chats).json()["chats"][0]["title"], "Cebu")

    def test_follow_up_requires_matching_account_and_latest_turn(self):
        second = f"{self.chat}/turns/{uuid4()}/chatgpt"
        follow_up = {**self.message, "question": "Continue", "previousTurnId": self.turn_id,
                     "model": "other-model", "effort": "high"}
        self.assertEqual(self.client.put(second, json=follow_up).status_code, 409)
        self.assertEqual(self.client.get(self.chat).status_code, 404)
        self.assertEqual(self.client.put(self.plan, json=self.message).status_code, 200)
        self.assertEqual(self.client.put(second, json=self.message).status_code, 409)
        wrong_account = {**follow_up, "accountKey": str(uuid4())}
        self.assertEqual(self.client.put(second, json=wrong_account).status_code, 409)
        self.assertEqual(self.client.put(second, json=follow_up).status_code, 200)
        self.assertEqual(self.client.put(second, json=follow_up).status_code, 200)
        self.assertEqual(self.client.put(second, json=wrong_account).status_code, 409)
        third = f"{self.chat}/turns/{uuid4()}/chatgpt"
        self.assertEqual(self.client.put(third, json=follow_up).status_code, 409)
        turns = self.client.get(self.chat).json()["exchanges"]
        self.assertEqual([turn["question"] for turn in turns], ["Plan", "Continue"])
        self.assertEqual(
            [(turn["model"], turn["effort"]) for turn in turns],
            [("gpt-6.2-sol", "medium"), ("other-model", "high")],
        )

    def test_version_nine_chat_requires_explicit_one_time_binding(self):
        self.assertEqual(self.client.put(self.plan, json=self.message).status_code, 200)
        with session.get_connection() as db:
            db.execute("ALTER TABLE conversations DROP COLUMN desktop_account_key")
            db.execute("PRAGMA user_version = 9")
        session.init_db()
        self.assertIsNone(self.client.get(self.chat).json()["accountKey"])
        second = f"{self.chat}/turns/{uuid4()}/chatgpt"
        bind = self.chat + "/bind-chatgpt"
        binding = {"accountKey": self.message["accountKey"], "previousTurnId": self.turn_id}
        follow_up = {**self.message, **binding, "question": "Continue"}
        self.assertEqual(self.client.put(second, json=follow_up).status_code, 409)
        self.assertEqual(self.client.post(bind, json={**binding, "previousTurnId": str(uuid4())}).status_code, 409)
        self.assertIsNone(self.client.get(self.chat).json()["accountKey"])
        self.assertEqual(self.client.post(bind, json=binding).json(), {"accountKey": binding["accountKey"]})
        self.assertEqual(self.client.post(bind, json=binding).status_code, 200)
        self.assertEqual(self.client.post(bind, json={**binding, "accountKey": str(uuid4())}).status_code, 409)
        session.init_db()
        self.assertEqual(self.client.get(self.chat).json()["accountKey"], binding["accountKey"])
        self.assertEqual(self.client.put(second, json=follow_up).status_code, 200)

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
        self.assertEqual(self.client.put(self.plan, json={**self.body, "connection": "chatgpt"}).status_code, 400)
        self.assertEqual(self.client.put(self.plan, json={**self.message, "accountKey": "bad"}).status_code, 422)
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
        binding = {"accountKey": self.message["accountKey"], "previousTurnId": self.turn_id}
        self.assertEqual(self.client.post(self.chat + "/bind-chatgpt", json=binding).status_code, 404)
        self.assertEqual(self.client.put(self.plan, json=self.message).status_code, 409)
        branch = self.client.post(self.turn + "/branch", json={"question": "Plan", "model": self.body["model"]}).json()
        path = f"{self.chats}/{branch['id']}"
        turn = f"{path}/turns/{branch['exchanges'][-1]['id']}"
        for body in [{**self.body, "reply": "Re"}, {**self.body, "effort": "high"}, self.body]:
            self.assertEqual(self.client.put(turn, json=body).status_code, 200)
        self.assertEqual(self.client.get(path).json()["exchanges"][-1]["effort"], "high")
