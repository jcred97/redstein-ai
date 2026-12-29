import base64
import json
import unittest
from contextlib import closing, contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import ask, desktop_chats, desktop_projects
from app.db import conversation_repository, project_repository, session
from migration_fixture import remove_desktop_routing, remove_turn_routing, seed_history


PNG = {"name": "shot.png", "mime": "image/png", "data": base64.b64encode(b"\x89PNG\r\n\x1a\n").decode()}
JPEG = {"name": "photo.jpg", "mime": "image/jpeg", "data": base64.b64encode(b"\xff\xd8\xff").decode()}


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

    def test_codex_reopens_independent_threads_and_rotates_their_ids_on_save(self):
        project = self.client.post("/api/desktop/projects", json={"name": "Work"}).json()["id"]
        chats = {}
        for color in ("blue", "green"):
            chat, turn_id = f"{self.chats}/{uuid4()}", str(uuid4())
            first = {**self.body, "connection": "chatgpt", "mode": "codex", "projectId": project,
                     "accountKey": self.message["accountKey"], "codexThreadId": str(uuid4()),
                     "question": f"Remember  {color}"}
            route = f"{chat}/turns/{turn_id}/chatgpt"
            saved = self.client.put(route, json=first).json()
            self.assertEqual(saved["title"], f"Remember {color}")
            self.assertFalse(saved["needs_title"])
            self.assertEqual(saved["projectId"], project)
            self.assertNotIn("codexThreadId", saved)
            self.assertEqual(self.client.put(route, json=first).json(), saved)
            chats[chat] = (color, turn_id, first)
        session.init_db()
        for summary in self.client.get(self.chats).json()["chats"]:
            self.assertEqual((summary["mode"], summary["model"]), ("codex", self.body["model"]))
            self.assertNotIn("codexThreadId", summary)
            self.assertNotIn("accountKey", summary)
        for chat, (color, turn_id, first) in chats.items():
            loaded = self.client.get(chat).json()
            self.assertEqual(loaded["codexThreadId"], first["codexThreadId"])
            self.assertEqual(loaded["accountKey"], first["accountKey"])
            self.assertEqual(loaded["model"], first["model"])
            self.assertEqual(loaded["mode"], "codex")
            self.assertFalse(loaded["localOnly"])
            self.assertEqual(self.client.patch(chat, json={"pinned": True}).json()["model"], first["model"])
            second = {**first, "previousTurnId": turn_id, "previousCodexThreadId": loaded["codexThreadId"],
                      "codexThreadId": str(uuid4()), "question": "Which color?", "reply": color}
            route = f"{chat}/turns/{uuid4()}/chatgpt"
            self.assertEqual(self.client.put(route, json=second).status_code, 200)
            self.assertEqual(self.client.put(route, json=second).status_code, 200)
            session.init_db()
            result = self.client.get(chat).json()
            self.assertEqual(result["codexThreadId"], second["codexThreadId"])
            self.assertEqual([item["reply"] for item in result["exchanges"]], ["Reply", color])
            self.assertEqual(self.client.delete(chat).status_code, 200)
            self.assertEqual(self.client.put(route, json=second).status_code, 410)
        with session.get_connection() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM desktop_codex_threads").fetchone()[0], 0)

    def test_codex_rejects_mismatched_history_and_other_routes(self):
        first = {**self.body, "connection": "chatgpt", "mode": "codex",
                 "accountKey": self.message["accountKey"], "codexThreadId": str(uuid4())}
        for change in [{"codexThreadId": None}, {"reply": ""}, {"mode": "chat"}, {"effort": "low"}, {"attachments": [PNG]},
                       {"previousCodexThreadId": str(uuid4())}, {"previousTurnId": str(uuid4())}]:
            self.assertEqual(self.client.put(self.plan, json={**first, **change}).status_code, 409)
        self.assertEqual(self.client.put(self.plan, json=first).status_code, 200)
        other = f"{self.chats}/{uuid4()}/turns/{uuid4()}/chatgpt"
        self.assertEqual(self.client.put(other, json=first).status_code, 409)
        self.assertEqual(self.client.put(self.plan, json={**first, "codexThreadId": str(uuid4())}).status_code, 409)
        second = {**first, "previousTurnId": self.turn_id, "previousCodexThreadId": first["codexThreadId"],
                  "codexThreadId": str(uuid4())}
        path = f"{self.chat}/turns/{uuid4()}"
        for change in [{"accountKey": str(uuid4())}, {"previousTurnId": str(uuid4())}, {"previousTurnId": None},
                       {"previousCodexThreadId": str(uuid4())}, {"previousCodexThreadId": None},
                       {"codexThreadId": first["codexThreadId"]}, {"model": "different"}]:
            self.assertEqual(self.client.put(path + "/chatgpt", json={**second, **change}).status_code, 409)
        previous = {"previousTurnId": self.turn_id}
        self.assertEqual(self.client.put(self.chat + "/local-only", json=previous).status_code, 409)
        self.assertEqual(self.client.put(path + "/chatgpt", json={**self.message, **previous}).status_code, 409)
        self.assertEqual(self.client.put(path + "/ollama", json={**self.body, **previous, "connection": "ollama"}).status_code, 404)
        self.assertEqual(self.client.put(path, json={**self.body, **previous}).status_code, 409)
        self.assertEqual(len(self.client.get(self.chats).json()["chats"]), 1)
        self.assertEqual(len(self.client.get(self.chat).json()["exchanges"]), 1)

    def test_legacy_ollama_history_survives_restart_but_no_longer_accepts_turns_or_cloud_access(self):
        with session.get_connection() as db:
            seed_history(db, self.chat_id, [(self.turn_id, "ollama", "tiny:latest")])
        session.init_db()
        original = self.client.get(self.chat).json()
        self.assertEqual(original["provider"], "ollama")
        self.assertEqual(original["exchanges"][0]["model"], "tiny:latest")
        self.assertFalse(original["localOnly"])
        self.assertEqual(self.client.get(self.chat + "/route").json()["provider"], "ollama")
        previous = {"previousTurnId": self.turn_id}
        path = f"{self.chat}/turns/{uuid4()}"
        for suffix, body in [("", self.body), ("/chatgpt", self.message),
                             ("/llama-cpp", {**self.body, "connection": "llama-cpp", "model": str(uuid4())})]:
            self.assertEqual(self.client.put(path + suffix, json={**body, **previous}).status_code, 409)
        self.assertEqual(self.client.put(self.chat + "/local-only", json=previous).status_code, 409)
        self.assertEqual(self.client.put(path + "/ollama", json=self.body).status_code, 404)
        self.assertEqual(self.client.post(self.chat + "/continue-llama", json=previous).status_code, 404)
        self.assertEqual(self.client.get(self.chat).json(), original)
        request = {"question": "Local", "model": self.body["model"]}
        with patch.object(desktop_chats, "read_openai_key") as title_key, patch.object(ask, "read_openai_key") as key:
            title = self.client.post(self.chat + "/title", json={"turn_id": self.turn_id})
            self.assertEqual(title.json(), {"title": "Legacy"})
            self.assertEqual(self.client.post(self.turn + "/branch", json=request).status_code, 404)
            result = self.client.post("/api/ask", json={**request, "chat_id": self.chat_id, "turn_id": self.turn_id})
            self.assertEqual(result.status_code, 404)
            title_key.assert_not_called()
            key.assert_not_called()

    def test_mixed_history_ending_in_legacy_local_stays_read_only(self):
        first = str(uuid4())
        with session.get_connection() as db:
            seed_history(db, self.chat_id, [(first, "openai-api", self.body["model"]),
                                            (self.turn_id, "ollama", "tiny:latest")])
        original = self.client.get(self.chat).json()
        self.assertEqual([item["connection"] for item in original["exchanges"]], ["openai-api", "ollama"])
        path = f"{self.chat}/turns/{uuid4()}"
        follow = {**self.body, "previousTurnId": self.turn_id, "reply": ""}
        self.assertEqual(self.client.put(path, json=follow).status_code, 409)
        with patch.object(ask, "read_openai_key") as key:
            request = {**self.body, "chat_id": self.chat_id, "turn_id": first}
            self.assertEqual(self.client.post("/api/ask", json=request).status_code, 404)
            key.assert_not_called()
        self.assertEqual(self.client.get(self.chat).json(), original)

    def test_local_only_before_first_reply_survives_restart_and_local_switch(self):
        lock = self.chat + "/local-only"
        route = self.chat + "/route"
        self.assertEqual(self.client.get(route).json(), {"exists": False, "localOnly": False})
        self.assertEqual(self.client.put(lock, json={}).json(), {"localOnly": True})
        session.init_db()
        self.assertEqual(self.client.get(route).json(), {"exists": False, "localOnly": True})
        self.assertEqual(self.client.get(self.chats).json()["chats"], [])
        self.assertEqual(self.client.put(self.turn, json=self.body).status_code, 409)
        self.assertEqual(self.client.put(self.plan, json=self.message).status_code, 409)
        standard = {**self.body, "connection": "llama-cpp", "model": str(uuid4())}
        self.assertTrue(self.client.put(self.turn + "/llama-cpp", json=standard).json()["localOnly"])
        self.assertEqual(self.client.get(route).json(), {"exists": True, "localOnly": True, "provider": "llama.cpp"})
        self.assertTrue(self.client.get(self.chats).json()["chats"][0]["localOnly"])
        self.assertTrue(self.client.patch(self.chat, json={"pinned": True}).json()["localOnly"])
        next_turn = f"{self.chat}/turns/{uuid4()}"
        self.assertEqual(self.client.put(next_turn, json={**self.body, "previousTurnId": self.turn_id}).status_code, 409)

    def test_completed_chatgpt_images_reopen_and_require_identical_retries(self):
        message = {**self.message, "attachments": [PNG, JPEG]}
        expected = [
            {"name": "shot.png", "mime": "image/png", "size": 8},
            {"name": "photo.jpg", "mime": "image/jpeg", "size": 3},
        ]
        saved = self.client.put(self.plan, json=message)
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.json()["attachments"], expected)
        self.assertFalse(saved.json()["needs_title"])
        session.init_db()
        self.assertEqual(self.client.put(self.plan, json=message).json(), saved.json())
        other = {**JPEG, "data": base64.b64encode(b"\xff\xd8\xff\x00").decode()}
        for files in (None, [], [JPEG, PNG], [PNG, other], [{**PNG, "name": "new.png"}, JPEG]):
            result = self.client.put(self.plan, json={**message, "attachments": files})
            self.assertEqual(result.status_code, 409)
        turn, = self.client.get(self.chat).json()["exchanges"]
        self.assertEqual(turn["attachments"], expected)
        for index, image in enumerate((PNG, JPEG)):
            response = self.client.get(f"{self.turn}/images/{index}")
            self.assertEqual(response.json(), {"mime": image["mime"], "data": image["data"]})
            self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertEqual(self.client.get(self.turn + "/images/0?workspace=coding").status_code, 404)

    def test_chatgpt_images_are_not_replayed_across_connection_switches(self):
        self.assertEqual(self.client.put(self.plan, json={**self.message, "attachments": [PNG]}).status_code, 200)
        api_id = str(uuid4())
        api_turn = f"{self.chat}/turns/{api_id}"
        api = {**self.body, "question": "Next", "reply": "", "previousTurnId": self.turn_id,
               "accountKey": self.message["accountKey"]}
        self.assertEqual(self.client.put(api_turn, json=api).status_code, 200)
        request = ask.AskRequest(question="Next", model=api["model"], chat_id=self.chat_id, turn_id=api_id,
                                 account_key=api["accountKey"])
        self.assertEqual(ask.active_history(request, "Next"), [
            {"role": "user", "content": "Plan"}, {"role": "assistant", "content": "Reply"},
        ])
        self.assertEqual(conversation_repository.turn_attachments(self.chat_id, api_id), [])
        with patch.object(ask, "read_openai_key") as key:
            replay = {**self.body, "chat_id": self.chat_id, "turn_id": self.turn_id, "account_key": api["accountKey"]}
            self.assertEqual(self.client.post("/api/ask", json=replay).status_code, 404)
            key.assert_not_called()
        self.assertEqual(self.client.put(api_turn, json={**api, "reply": "Done"}).status_code, 200)
        follow_up = {**self.message, "previousTurnId": api_id}
        path = f"{self.chat}/turns/{uuid4()}/chatgpt"
        self.assertEqual(self.client.put(path, json=follow_up).status_code, 200)
        turns = self.client.get(self.chat).json()["exchanges"]
        self.assertEqual(["attachments" in turn for turn in turns], [True, False, False])

    def test_openai_switches_preserve_history_account_and_turn_routes(self):
        self.assertEqual(self.client.put(self.turn, json=self.body).status_code, 200)
        second, third = str(uuid4()), str(uuid4())
        plan_path = f"{self.chat}/turns/{second}/chatgpt"
        plan = {**self.message, "question": "Continue", "reply": "Done", "previousTurnId": self.turn_id}
        self.assertEqual(self.client.put(plan_path, json=self.message).status_code, 409)
        self.assertEqual(self.client.put(plan_path, json=plan).status_code, 200)
        self.assertEqual(self.client.get(self.chat).json()["connection"], "chatgpt")

        api_path = f"{self.chat}/turns/{third}"
        draft = {**self.body, "question": "Recall", "reply": "", "previousTurnId": second,
                 "accountKey": plan["accountKey"]}
        for change in [{"accountKey": None}, {"accountKey": str(uuid4())}, {"previousTurnId": self.turn_id}]:
            self.assertEqual(self.client.put(api_path, json={**draft, **change}).status_code, 409)
        self.assertEqual(self.client.put(f"{self.chat}/turns/{second}", json=draft).status_code, 409)
        self.assertEqual(self.client.put(api_path, json=draft).status_code, 200)
        request = ask.AskRequest(question="Recall", model=draft["model"], chat_id=self.chat_id,
                                 turn_id=third, account_key=plan["accountKey"])
        self.assertEqual(ask.active_history(request, "Recall"), [
            {"role": "user", "content": "Plan"}, {"role": "assistant", "content": "Reply"},
            {"role": "user", "content": "Continue"}, {"role": "assistant", "content": "Done"},
        ])
        self.assertEqual(self.client.put(api_path, json={**draft, "reply": "Remembered"}).status_code, 200)
        session.init_db()
        loaded = self.client.get(self.chat).json()
        self.assertEqual(loaded["accountKey"], plan["accountKey"])
        self.assertEqual(loaded["connection"], "openai-api")
        self.assertEqual([turn["connection"] for turn in loaded["exchanges"]],
                         ["openai-api", "chatgpt", "openai-api"])
        next_plan = f"{self.chat}/turns/{uuid4()}/chatgpt"
        follow_up = {**plan, "previousTurnId": third}
        self.assertEqual(self.client.put(next_plan, json={**follow_up, "accountKey": str(uuid4())}).status_code, 409)
        self.assertEqual(self.client.put(next_plan, json=follow_up).status_code, 200)

    def test_mixed_chat_preserves_account_and_turn_routes(self):
        second, third, fourth = [str(uuid4()) for _ in range(3)]
        plan = self.message
        with session.get_connection() as db:
            seed_history(db, self.chat_id, [(self.turn_id, "ollama", "gemma3"),
                                            (second, "ollama", "tiny"),
                                            (third, "chatgpt", plan["model"])], account=plan["accountKey"])
        next_turn = f"{self.chat}/turns/{fourth}"
        switched = {**plan, "previousTurnId": third, "accountKey": str(uuid4())}
        self.assertEqual(self.client.put(next_turn + "/chatgpt", json=switched).status_code, 409)
        api = {**self.body, "previousTurnId": third, "reply": ""}
        self.assertEqual(self.client.put(next_turn, json=api).status_code, 409)
        api["accountKey"] = plan["accountKey"]
        self.assertEqual(self.client.put(next_turn, json=api).status_code, 200)
        self.assertEqual(self.client.put(next_turn, json={**api, "reply": "API reply"}).status_code, 200)
        loaded = self.client.get(self.chat).json()
        self.assertEqual(loaded["accountKey"], plan["accountKey"])
        self.assertEqual(loaded["connection"], "openai-api")
        self.assertEqual([item["connection"] for item in loaded["exchanges"]],
                         ["ollama", "ollama", "chatgpt", "openai-api"])
        request = {"question": api["question"], "model": api["model"], "chat_id": self.chat_id, "turn_id": fourth}
        self.assertEqual(self.client.post("/api/ask", json=request).status_code, 409)
        self.assertEqual(len(ask.active_history(ask.AskRequest(**request, account_key=api["accountKey"]), api["question"])), 6)

    def test_chatgpt_resumes_after_unanswered_api_turns_without_removing_them(self):
        self.assertEqual(self.client.put(self.plan, json=self.message).status_code, 200)
        gap, answered, latest = [str(uuid4()) for _ in range(3)]
        api = {**self.body, "accountKey": self.message["accountKey"]}
        for turn_id, previous, question, reply in [
            (gap, self.turn_id, "First attempt", ""),
            (answered, gap, "Next attempt", "Done"),
            (latest, answered, "Stopped", ""),
        ]:
            payload = {**api, "question": question, "reply": reply, "previousTurnId": previous}
            self.assertEqual(self.client.put(f"{self.chat}/turns/{turn_id}", json=payload).status_code, 200)
        session.init_db()
        saved = self.client.get(self.chat).json()["exchanges"]
        self.assertEqual([turn["reply"] for turn in saved], ["Reply", "", "Done", ""])
        request = ask.AskRequest(question="Stopped", model=api["model"], chat_id=self.chat_id, turn_id=latest,
                                 account_key=api["accountKey"])
        self.assertEqual(ask.active_history(request, "Stopped"), [
            {"role": "user", "content": "Plan"}, {"role": "assistant", "content": "Reply"},
            {"role": "user", "content": "Next attempt"}, {"role": "assistant", "content": "Done"},
        ])
        route = f"{self.chat}/turns/{uuid4()}/chatgpt"
        plan = {**self.message, "question": "Continue"}
        self.assertEqual(self.client.put(route, json={**plan, "previousTurnId": answered}).status_code, 409)
        self.assertEqual(self.client.put(route, json={**plan, "previousTurnId": latest}).status_code, 200)
        session.init_db()
        loaded = self.client.get(self.chat).json()
        self.assertEqual(loaded["connection"], "chatgpt")
        self.assertEqual(loaded["exchanges"][:-1], saved)

    def test_unsupported_api_history_blocks_switching_without_changing_the_chat(self):
        histories = {
            "image": {"attachments": [PNG]},
            "attachment": {"attachments": [{"name": "a.txt", "mime": "text/plain", "data": "YQ=="}]},
            "unanswered_attachment": {"reply": "", "attachments": [{"name": "a.txt", "mime": "text/plain", "data": "YQ=="}]},
            "unanswered": {"reply": ""},
        }
        for history, changes in histories.items():
            for connection, model in [("llama-cpp", str(uuid4())), ("llama-cpp-uncensored", str(uuid4()))]:
                with self.subTest(history=history, connection=connection):
                    chat = f"{self.chats}/{uuid4()}"
                    turn_id = str(uuid4())
                    first = self.client.put(f"{chat}/turns/{turn_id}", json={**self.body, **changes})
                    self.assertEqual(first.status_code, 200)
                    original = self.client.get(chat).json()
                    self.assertEqual(original["connection"], "openai-api")
                    previous = {"previousTurnId": turn_id}
                    follow_up = {**previous, "connection": connection, "model": model,
                                 "question": "Continue", "reply": "Done"}
                    blocked = [("/local-only", previous), (f"/turns/{uuid4()}/llama-cpp", follow_up)]
                    if "attachments" in changes:
                        blocked.append((f"/turns/{uuid4()}/chatgpt", {**self.message, **previous}))
                    for path, body in blocked:
                        self.assertEqual(self.client.put(chat + path, json=body).status_code, 409)
                        self.assertEqual(self.client.get(chat).json(), original)
                        self.assertEqual(self.client.get(chat + "/route").json(), {"exists": True, "localOnly": False})

    def test_cloud_chat_rejects_new_local_lock_but_honors_existing_legacy_lock(self):
        lock = self.chat + "/local-only"
        body = {"previousTurnId": self.turn_id}
        self.assertEqual(self.client.put(self.turn, json={**self.body, "reply": ""}).status_code, 200)
        self.assertEqual(self.client.put(lock, json=body).status_code, 409)
        self.assertEqual(self.client.put(self.turn, json=self.body).status_code, 200)
        self.assertEqual(self.client.put(lock, json={}).status_code, 409)
        self.assertEqual(self.client.put(lock, json=body).status_code, 409)
        self.assertFalse(self.client.get(self.chat).json()["localOnly"])
        with session.get_connection() as db:
            db.execute("INSERT INTO desktop_local_only(chat_id) VALUES (?)", (self.chat_id,))
        self.assertIs(self.client.get(self.chat).json()["localOnly"], True)
        self.assertEqual(self.client.put(self.turn, json=self.body).status_code, 409)
        request = {"question": self.body["question"], "model": self.body["model"]}
        with patch.object(desktop_chats, "read_openai_key") as title_key, patch.object(ask, "read_openai_key") as key:
            self.client.post(self.chat + "/title", json={"turn_id": self.turn_id})
            self.assertEqual(self.client.post(self.turn + "/branch", json=request).status_code, 404)
            result = self.client.post("/api/ask", json={**request, "chat_id": self.chat_id, "turn_id": self.turn_id})
            self.assertEqual(result.status_code, 404)
            title_key.assert_not_called()
            key.assert_not_called()
        conversation_repository.save_summary(self.chat_id, "hashed", "Summary")
        self.assertIsNone(conversation_repository.get_summary(self.chat_id, "hashed"))

    def test_version_ten_backfills_uncensored_locks(self):
        with session.get_connection() as db:
            seed_history(db, self.chat_id, [(self.turn_id, "ollama-uncensored", "qwen-abliterated")])
            remove_turn_routing(db)
            db.execute("PRAGMA user_version = 10")
        session.init_db()
        loaded = self.client.get(self.chat).json()
        self.assertTrue(loaded["localOnly"])
        self.assertEqual(loaded["exchanges"][0]["connection"], "ollama-uncensored")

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
            remove_turn_routing(db)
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
        webp = {"name": "image.webp", "mime": "image/webp", "data": base64.b64encode(b"RIFF1234WEBP").decode()}
        for change in [{"model": ""}, {"reply": "  "}, {"mode": "codex"}, {"provider": "unknown"},
                       {"reply": "", "attachments": [PNG]}, {"attachments": [PNG, webp]},
                       {"attachments": [PNG] * 5}, {"attachments": [{**JPEG, "data": PNG["data"]}]},
                       {"effort": "bogus"}, {"attachments": [{"name": "a.txt", "mime": "text/plain", "data": "YQ=="}]}]:
            result = self.client.put(self.plan, json={**self.message, **change})
            self.assertIn(result.status_code, (400, 409, 422))
        self.assertEqual(self.client.get(self.chats).json()["chats"], [])

    def test_interrupted_api_stream_leaves_only_the_question_and_no_context_after_reopening(self):
        staged = {**self.body, "reply": ""}
        self.assertEqual(self.client.put(self.turn, json=staged).status_code, 200)
        original = self.client.get(self.chat).json()
        stream = httpx.Response(200, text='data: {"type":"response.output_text.delta","delta":"Part"}\n\n')
        request = {"question": staged["question"], "model": staged["model"],
                   "chat_id": self.chat_id, "turn_id": self.turn_id}
        with patch.object(ask, "read_openai_key", return_value="test-key"), \
                patch.object(httpx.AsyncHTTPTransport, "handle_async_request", return_value=stream):
            response = self.client.post("/api/ask", json=request, headers={"Accept": ask.STREAM_TYPE})
        delta, error = [json.loads(line) for line in response.text.splitlines()]
        self.assertEqual(delta, {"delta": "Part"})
        self.assertIn("error", error)

        session.init_db()
        self.assertEqual(self.client.get(self.chat).json(), original)
        next_id = uuid4()
        next_turn = {**staged, "question": "Continue"}
        self.assertEqual(self.client.put(f"{self.chat}/turns/{next_id}", json=next_turn).status_code, 200)
        follow_up = ask.AskRequest(question="Continue", model=staged["model"], chat_id=self.chat_id, turn_id=next_id)
        self.assertEqual(ask.active_history(follow_up, "Continue"), [])

    def test_api_retry_records_the_effort_used_for_the_reply(self):
        question = {**self.body, "reply": "", "effort": "low"}
        self.assertEqual(self.client.put(self.turn, json=question).status_code, 200)
        self.assertEqual(self.client.put(self.turn, json={**self.body, "effort": "high"}).status_code, 200)
        self.assertEqual(self.client.put(self.turn, json=question).status_code, 200)
        self.assertEqual(self.client.get(self.chat).json()["exchanges"][0]["effort"], "high")

    def test_branch_final_save_records_effort_and_an_idempotent_retry_preserves_it(self):
        self.assertEqual(self.client.put(self.turn, json=self.body).status_code, 200)
        binding = {"accountKey": self.message["accountKey"], "previousTurnId": self.turn_id}
        self.assertEqual(self.client.post(self.chat + "/bind-chatgpt", json=binding).status_code, 404)
        self.assertEqual(self.client.put(self.plan, json=self.message).status_code, 409)
        branch = self.client.post(self.turn + "/branch", json={"question": "Plan", "model": self.body["model"]}).json()
        path = f"{self.chats}/{branch['id']}"
        turn = f"{path}/turns/{branch['exchanges'][-1]['id']}"
        for body in [{**self.body, "effort": "high"}, self.body]:
            self.assertEqual(self.client.put(turn, json=body).status_code, 200)
        self.assertEqual(self.client.get(path).json()["exchanges"][-1]["effort"], "high")
