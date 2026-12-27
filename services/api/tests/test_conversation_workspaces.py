import base64
import sqlite3
import struct
import unittest
import zlib
from contextlib import closing
from unittest.mock import patch
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import ask, desktop_chats, desktop_projects
from app.db import conversation_repository, project_repository, session
from app.services import chat_service
from migration_fixture import seed_history


def png_reply(width=512, rgba=False, *, height=512, compression=-1, padding=0):
    def chunk(kind, payload):
        return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", zlib.crc32(kind + payload))

    header = struct.pack(">IIBBBBB", width, height, 8, 6 if rgba else 2, 0, 0, 0)
    pixels = bytes(height * (1 + width * (4 if rgba else 3)))
    metadata = chunk(b"tEXt", b"Comment\0" + b"x" * padding) if padding else b""
    png = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + metadata
           + chunk(b"IDAT", zlib.compress(pixels, compression)) + chunk(b"IEND", b""))
    return base64.b64encode(png).decode("ascii")


class ConversationWorkspaceTests(unittest.TestCase):
    def setUp(self):
        self.db = self.enterContext(closing(sqlite3.connect(":memory:", check_same_thread=False)))
        self.db.row_factory = sqlite3.Row
        for module in (session, conversation_repository, project_repository):
            self.enterContext(patch.object(module, "get_connection", return_value=self.db))
        session.init_db()
        app = FastAPI()
        for router in (ask.router, desktop_chats.router, desktop_projects.router):
            app.include_router(router)
        self.client = self.enterContext(TestClient(app))
        self.chats = "/api/desktop/chats"
        self.coding = {"workspace": "coding"}
        self.body = {"question": "Plan", "reply": "First", "model": "gpt-6-luna"}
        self.plan = {**self.body, "connection": "chatgpt", "accountKey": str(uuid4())}
        self.codex = {**self.plan, "mode": "codex", "codexThreadId": str(uuid4())}

    def coding_project(self, name):
        return self.client.post("/api/desktop/projects", params=self.coding, json={"name": name}).json()["id"]

    def test_existing_continuation_preserves_locked_standard_history_and_survives_source_deletion(self):
        project = self.client.post("/api/desktop/projects", json={"name": "Local"}).json()["id"]
        source_id, copy_id = str(uuid4()), str(uuid4())
        source, chat = f"{self.chats}/{source_id}", f"{self.chats}/{copy_id}"
        first, latest, model = str(uuid4()), str(uuid4()), str(uuid4())
        turns = [(first, "ollama-uncensored", "private-uncensored:latest"), (latest, "ollama", "tiny:latest")]
        seed_history(self.db, source_id, turns, locked=True, project=project)
        seed_history(self.db, copy_id, turns, locked=True, project=project, continuation=model)
        original = self.client.get(source).json()
        self.assertEqual(original["projectId"], project)
        self.client.delete(source).raise_for_status()
        session.init_db()
        loaded = self.client.get(chat).json()
        self.assertEqual(loaded["exchanges"], original["exchanges"])
        self.assertEqual(loaded["inheritedThrough"], latest)
        summary, = self.client.get(self.chats).json()["chats"]
        renamed = self.client.patch(chat, json={"title": "Independent"}).json()
        for record in (summary, loaded, renamed):
            self.assertTrue(record["localOnly"])
            self.assertEqual(record["projectId"], project)
            self.assertEqual((record["provider"], record["connection"], record["model"]),
                             ("llama.cpp", "llama-cpp", model))
        turn = str(uuid4())
        route = f"{chat}/turns/{turn}/llama-cpp"
        switched = str(uuid4())
        reply = {**self.body, "model": switched, "connection": "llama-cpp-uncensored", "previousTurnId": latest}
        self.assertEqual(self.client.put(route, json={**reply, "previousTurnId": first}).status_code, 409)
        self.client.put(route, json=reply).raise_for_status()
        self.client.put(route, json=reply).raise_for_status()
        self.assertEqual(self.client.get(self.chats).json()["chats"][0]["model"], switched)
        next_turn = f"{chat}/turns/{uuid4()}/llama-cpp"
        self.client.put(next_turn, json={**reply, "previousTurnId": turn}).raise_for_status()
        session.init_db()
        reopened = self.client.get(chat).json()
        self.assertEqual(reopened["inheritedThrough"], latest)
        self.assertEqual(reopened["exchanges"][:2], original["exchanges"])
        self.assertEqual([turn["model"] for turn in reopened["exchanges"][2:]], [switched, switched])
        self.client.delete(chat).raise_for_status()
        self.assertEqual(self.db.execute("SELECT count(*) FROM desktop_llama_continuations").fetchone()[0], 0)

    def test_existing_coding_continuation_checks_scope_and_binding_before_restore_and_save(self):
        project = self.coding_project("Local")
        other = self.coding_project("Other")
        source_id, copy_id, turn = str(uuid4()), str(uuid4()), str(uuid4())
        chat, destination = f"{self.chats}/{source_id}", f"{self.chats}/{copy_id}"
        request = {"model": str(uuid4()), "connection": "llama-cpp-uncensored"}
        turns = [(turn, "ollama-uncensored", "private-uncensored:latest")]
        seed_history(self.db, source_id, turns, workspace="coding", locked=True, project=project)
        seed_history(self.db, copy_id, turns, workspace="coding", locked=True, project=project,
                     continuation=request["model"])
        self.assertEqual(self.client.get(destination).status_code, 404)
        loaded = self.client.get(destination, params=self.coding).json()
        self.assertEqual((loaded["model"], loaded["projectId"]), (request["model"], project))
        save = f"{destination}/turns/{uuid4()}/llama-cpp"
        reply = {**self.body, "model": request["model"], "connection": request["connection"],
                 "projectId": project, "previousTurnId": turn}
        wrong = self.client.put(save, params=self.coding, json={**reply, "projectId": other})
        self.assertEqual(wrong.status_code, 409)
        reply.update(connection="llama-cpp", model=str(uuid4()))
        self.client.put(save, params=self.coding, json=reply).raise_for_status()
        restored = self.client.get(destination, params=self.coding).raise_for_status().json()
        self.assertEqual((restored["model"], restored["connection"]), (reply["model"], "llama-cpp"))
        self.assertTrue(restored["localOnly"])
        self.db.execute("UPDATE desktop_llama_continuations SET inherited_through = ?", (str(uuid4()),))
        self.db.commit()
        self.assertEqual(self.client.get(destination, params=self.coding).status_code, 404)
        self.assertEqual(self.client.put(save, params=self.coding, json=reply).status_code, 409)
        self.client.delete(destination, params=self.coding).raise_for_status()
        self.assertEqual(len(self.client.get(chat, params=self.coding).json()["exchanges"]), 1)

    def test_existing_continuation_rejects_mixed_cloud_turns_incomplete_history_and_lost_locks(self):
        for invalid in ("cloud", "incomplete", "lock", "attachment"):
            chat_id, turn = str(uuid4()), str(uuid4())
            turns = [(turn, "ollama", "tiny:latest")]
            if invalid == "cloud":
                turns.insert(0, (str(uuid4()), "openai-api", "gpt"))
            seed_history(self.db, chat_id, turns, locked=True, continuation=str(uuid4()))
            with self.db:
                if invalid == "incomplete":
                    self.db.execute("DELETE FROM messages WHERE desktop_turn_id = ? AND role = 'assistant'", (turn,))
                if invalid == "lock":
                    self.db.execute("DELETE FROM desktop_local_only WHERE chat_id = ?", (chat_id,))
                if invalid == "attachment":
                    self.db.execute("""INSERT INTO desktop_attachments SELECT id, 0, 'f', 'text/plain', X'41'
                                       FROM messages WHERE desktop_turn_id = ? AND role = 'user'""", (turn,))
            self.assertEqual(self.client.get(f"{self.chats}/{chat_id}").status_code, 404)
        self.assertEqual(len(self.client.get(self.chats).json()["chats"]), 4)

    def test_local_image_is_saved_once_and_excluded_from_user_files_and_text_history(self):
        chat, turn = f"{self.chats}/{uuid4()}", str(uuid4())
        path = f"{chat}/turns/{turn}"
        body = {**self.body, "model": str(uuid4()), "connection": "llama-cpp-uncensored"}
        image = png_reply()
        request = {**body, "replyImage": image}
        self.assertEqual(self.client.put(path + "/llama-cpp", json=request).status_code, 409)
        self.client.put(chat + "/local-only", json={}).raise_for_status()
        for _ in range(2):
            self.client.put(path + "/llama-cpp", json=request).raise_for_status()
        for changed in (body, {**body, "replyImage": png_reply(rgba=True)}):
            self.assertEqual(self.client.put(path + "/llama-cpp", json=changed).status_code, 409)
        followup = {**body, "question": "Next", "previousTurnId": turn}
        self.client.put(f"{chat}/turns/{uuid4()}/llama-cpp", json=followup).raise_for_status()
        session.init_db()
        loaded = self.client.get(chat).json()
        self.assertTrue(loaded["localOnly"])
        first, second = loaded["exchanges"]
        self.assertIs(first["replyImage"], True)
        self.assertEqual(first["reply"], body["reply"])
        self.assertNotIn("attachments", first)
        self.assertNotIn("replyImage", second)
        self.assertNotIn(image, str(loaded))
        result = self.client.get(path + "/image")
        self.assertEqual(result.json(), {"image": image})
        self.assertEqual(result.headers["Cache-Control"], "no-store")
        self.assertEqual(self.client.get(path + "/images/0").status_code, 404)
        self.assertEqual(self.client.get(path + "/image", params=self.coding).status_code, 404)
        self.client.delete(chat).raise_for_status()
        self.assertEqual(self.client.get(path + "/image").status_code, 404)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM desktop_attachments").fetchone()[0], 0)

    def test_local_images_keep_native_resolution_when_switching_checkpoints(self):
        chat = f"{self.chats}/{uuid4()}"
        body = {**self.body, "model": str(uuid4()), "connection": "llama-cpp-uncensored"}
        self.client.put(chat + "/local-only", json={}).raise_for_status()
        saved = {}
        for image in (png_reply(), png_reply(1024, rgba=True, height=1024, compression=0), png_reply()):
            turn = str(uuid4())
            path = f"{chat}/turns/{turn}"
            request = {**body, "replyImage": image}
            self.client.put(path + "/llama-cpp", json=request).raise_for_status()
            saved[path] = image
            body["previousTurnId"] = turn
        session.init_db()
        for path, image in saved.items():
            result = self.client.get(path + "/image").raise_for_status()
            self.assertEqual(result.json()["image"], image)
            self.assertEqual(self.client.get(path + "/image", params=self.coding).status_code, 404)

    def test_folder_only_images_keep_only_an_opaque_reference_across_retries_and_reopen(self):
        for connection, size in (("llama-cpp", 32), ("llama-cpp-uncensored", 32768)):
            chat = f"{self.chats}/{uuid4()}"
            turn = str(uuid4())
            path = f"{chat}/turns/{turn}"
            body = {**self.body, "model": str(uuid4()), "connection": connection}
            reference = base64.b64encode(bytes(size)).decode("ascii")
            request = {**body, "replyImageRef": reference}
            if connection == "llama-cpp-uncensored":
                self.assertEqual(self.client.put(path + "/llama-cpp", json=request).status_code, 409)
                self.client.put(chat + "/local-only", json={}).raise_for_status()
            for _ in range(2):
                saved = self.client.put(path + "/llama-cpp", json=request).json()
                self.assertIs(saved["replyImage"], True)
                self.assertNotIn(reference, str(saved))
            row, = self.db.execute("SELECT mime, data FROM desktop_attachments")
            self.assertEqual(tuple(row), (conversation_repository.IMAGE_REFERENCE_MIME, bytes(size)))
            changed = {**body, "replyImageRef": base64.b64encode(bytes(48)).decode("ascii")}
            for conflict in (body, changed, {**body, "replyImage": png_reply()}):
                self.assertEqual(self.client.put(path + "/llama-cpp", json=conflict).status_code, 409)
            followup = {**body, "previousTurnId": turn, "question": "Next"}
            self.client.put(f"{chat}/turns/{uuid4()}/llama-cpp", json=followup).raise_for_status()
            session.init_db()
            reopened = self.client.get(chat).json()
            first, second = reopened["exchanges"]
            self.assertIs(first["replyImage"], True)
            self.assertNotIn("attachments", first)
            self.assertNotIn("replyImage", second)
            self.assertNotIn(reference, str(reopened))
            result = self.client.get(path + "/image")
            self.assertEqual(result.json(), {"imageRef": reference})
            self.assertEqual(result.headers["Cache-Control"], "no-store")
            self.assertEqual(self.client.get(path + "/images/0").status_code, 404)
            self.assertEqual(self.client.get(path + "/image", params=self.coding).status_code, 404)
            self.client.delete(chat).raise_for_status()
            self.assertEqual(self.client.get(path + "/image").status_code, 404)
            self.assertEqual(self.db.execute("SELECT COUNT(*) FROM desktop_attachments").fetchone()[0], 0)

    def test_folder_only_images_require_one_bounded_reference_in_local_ask(self):
        chat = f"{self.chats}/{uuid4()}"
        path = f"{chat}/turns/{uuid4()}"
        body = {**self.body, "model": str(uuid4()), "connection": "llama-cpp"}
        for invalid in ("not base64", png_reply(), base64.b64encode(bytes(31)).decode("ascii"),
                        base64.b64encode(bytes(32769)).decode("ascii")):
            result = self.client.put(path + "/llama-cpp", json={**body, "replyImageRef": invalid})
            self.assertEqual(result.status_code, 400)
        reference = {"replyImageRef": base64.b64encode(bytes(64)).decode("ascii")}
        mixed = {**body, **reference, "replyImage": png_reply()}
        self.assertEqual(self.client.put(path + "/llama-cpp", json=mixed).status_code, 409)
        coding = {**body, **reference, "projectId": self.coding_project("Private")}
        self.assertEqual(self.client.put(path + "/llama-cpp", params=self.coding, json=coding).status_code, 409)
        for suffix, other in (("", self.body), ("/chatgpt", self.plan), ("/chatgpt", self.codex)):
            self.assertEqual(self.client.put(path + suffix, json={**other, **reference}).status_code, 409)
        self.assertEqual(self.client.get(chat).status_code, 404)

    def test_local_image_requires_a_valid_png_and_ask_local_connection(self):
        chat = f"{self.chats}/{uuid4()}"
        path = f"{chat}/turns/{uuid4()}"
        body = {**self.body, "model": str(uuid4()), "connection": "llama-cpp"}
        for bad in ("invalid", "a" * 8388612, png_reply(padding=2 * 1024 * 1024),
                    png_reply(511), png_reply(1024), png_reply(height=1024),
                    png_reply(768, height=768), png_reply()[:-8], png_reply(1024, height=1024)[:-8]):
            result = self.client.put(path + "/llama-cpp", json={**body, "replyImage": bad})
            self.assertEqual(result.status_code, 400)
        image = png_reply(rgba=True)
        self.assertEqual(self.client.put(path, json={**self.body, "replyImage": image}).status_code, 422)
        request = {**body, "replyImage": image}
        coding = {**request, "projectId": self.coding_project("Private")}
        self.assertEqual(self.client.put(path + "/llama-cpp", params=self.coding, json=coding).status_code, 409)
        self.assertEqual(self.client.get(chat).status_code, 404)
        self.client.put(path + "/llama-cpp", json=request).raise_for_status()
        self.assertEqual(self.client.get(path + "/image").json()["image"], image)

    def test_llama_cpp_requires_completed_local_turns_and_blocks_cloud_routes(self):
        chat_id, turn, model = str(uuid4()), str(uuid4()), str(uuid4())
        chat = f"{self.chats}/{chat_id}"
        route = f"{chat}/turns/{turn}/llama-cpp"
        first = {**self.body, "connection": "llama-cpp", "model": model}
        for change in ({"provider": "ollama"}, {"connection": "ollama"}, {"model": "file.gguf"},
                       {"accountKey": str(uuid4())}, {"reply": " "}, {"attachments": []},
                       {"effort": "high"}, {"codexThreadId": str(uuid4())}, {"mode": "codex"}):
            self.assertIn(self.client.put(route, json={**first, **change}).status_code, (409, 422))
        saved = self.client.put(route, json=first).json()
        self.assertFalse(saved["needs_title"])
        self.assertEqual(self.client.put(route, json=first).json(), saved)
        path = f"{chat}/turns/{uuid4()}"
        followup = {**first, "previousTurnId": turn, "reply": "Second"}
        for change in ({"previousTurnId": None}, {"previousTurnId": str(uuid4())}):
            self.assertEqual(self.client.put(path + "/llama-cpp", json={**followup, **change}).status_code, 409)
        for suffix, body in (("", self.body), ("/chatgpt", self.plan)):
            self.assertEqual(self.client.put(path + suffix, json={**body, "previousTurnId": turn}).status_code, 409)
        self.client.put(chat + "/local-only", json={"previousTurnId": turn}).raise_for_status()
        self.client.put(path + "/llama-cpp", json=followup).raise_for_status()
        session.init_db()
        loaded = self.client.get(chat).json()
        summary, = self.client.get(self.chats).json()["chats"]
        for item in (saved, loaded, summary):
            self.assertEqual((item["provider"], item["connection"], item["model"]), ("llama.cpp", "llama-cpp", model))
            self.assertTrue(item["localOnly"])
        self.assertEqual([item["reply"] for item in loaded["exchanges"]], ["First", "Second"])
        with self.assertRaises(ValueError):
            chat_service.check_cloud_access(chat_id)
        with patch.object(ask, "read_openai_key") as key:
            request = {**self.body, "chat_id": chat_id, "turn_id": turn}
            self.assertEqual(self.client.post("/api/ask", json=request).status_code, 404)
            key.assert_not_called()
        legacy_id = str(uuid4())
        legacy = f"{self.chats}/{legacy_id}/turns/"
        seed_history(self.db, legacy_id, [(turn, "ollama", "tiny")])
        self.assertEqual(self.client.put(legacy + str(uuid4()) + "/llama-cpp", json=followup).status_code, 409)

    def test_ask_switches_local_models_and_categories_without_changing_saved_history(self):
        chat = f"{self.chats}/{uuid4()}"
        expected = []
        previous = None
        for category in ("llama-cpp", "llama-cpp", "llama-cpp-uncensored", "llama-cpp-uncensored", "llama-cpp"):
            turn, model = str(uuid4()), str(uuid4())
            path = f"{chat}/turns/{turn}/llama-cpp"
            body = {**self.body, "model": model, "connection": category, "previousTurnId": previous}
            saved = self.client.put(path, json=body).raise_for_status().json()
            self.assertEqual(self.client.put(path, json=body).json(), saved)
            self.assertEqual(self.client.put(path, json={**body, "model": str(uuid4())}).status_code, 409)
            session.init_db()
            loaded = self.client.get(chat).json()
            summary, = self.client.get(self.chats).json()["chats"]
            for record in (saved, loaded, summary):
                self.assertTrue(record["localOnly"])
                self.assertEqual((record["connection"], record["model"]), (category, model))
            expected.append((turn, category, model))
            self.assertEqual([(t["id"], t["connection"], t["model"]) for t in loaded["exchanges"]], expected)
            previous = turn
        cloud = f"{chat}/turns/{uuid4()}"
        self.assertEqual(self.client.put(cloud, json={**self.body, "previousTurnId": previous}).status_code, 409)
        with self.db:
            self.db.execute("DELETE FROM desktop_local_only")
        self.assertEqual(self.client.get(chat).status_code, 404)
        self.assertEqual(self.client.put(chat + "/local-only", json={"previousTurnId": previous}).status_code, 409)

    def test_ask_protects_preexisting_standard_chat_even_before_lock_upgrade(self):
        chat_id, turn = str(uuid4()), str(uuid4())
        chat = f"{self.chats}/{chat_id}"
        body = {**self.body, "model": str(uuid4()), "connection": "llama-cpp"}
        self.client.put(f"{chat}/turns/{turn}/llama-cpp", json=body).raise_for_status()
        with self.db:
            self.db.execute("DELETE FROM desktop_local_only")
        with self.assertRaises(ValueError):
            chat_service.check_cloud_access(chat_id)
        previous = {"previousTurnId": turn}
        path = f"{chat}/turns/{uuid4()}"
        self.assertEqual(self.client.put(path, json={**self.body, **previous}).status_code, 409)
        self.client.put(chat + "/local-only", json=previous).raise_for_status()
        session.init_db()
        loaded = self.client.get(chat).json()
        self.assertTrue(loaded["localOnly"])
        self.assertEqual(loaded["model"], body["model"])
        self.assertEqual(len(loaded["exchanges"]), 1)

    def test_ask_rejects_invalid_earlier_local_turn_on_reopen_and_save(self):
        for connection, model in (("openai-api", str(uuid4())), ("llama-cpp", "file.gguf")):
            chat = f"{self.chats}/{uuid4()}"
            first, latest = str(uuid4()), str(uuid4())
            body = {**self.body, "connection": "llama-cpp", "model": str(uuid4())}
            self.client.put(f"{chat}/turns/{first}/llama-cpp", json=body).raise_for_status()
            next_body = {**body, "model": str(uuid4()), "previousTurnId": first}
            self.client.put(f"{chat}/turns/{latest}/llama-cpp", json=next_body).raise_for_status()
            with self.db:
                self.db.execute(
                    "UPDATE messages SET turn_connection = ?, desktop_model = ? WHERE desktop_turn_id = ? AND role = 'user'",
                    (connection, model, first),
                )
            self.assertEqual(self.client.get(chat).status_code, 404)
            followup = {**body, "previousTurnId": latest}
            self.assertEqual(self.client.put(f"{chat}/turns/{uuid4()}/llama-cpp", json=followup).status_code, 409)

    def test_llama_cpp_requires_persistent_uncensored_lock_before_the_first_save(self):
        project = self.coding_project("Private")
        for params in ({}, self.coding):
            chat = f"{self.chats}/{uuid4()}"
            path = f"{chat}/turns/{uuid4()}/llama-cpp"
            lock = {"connection": "llama-cpp-uncensored", "projectId": project} if params else {}
            body = {**self.body, "connection": "llama-cpp-uncensored", "model": str(uuid4()), **lock}
            self.assertEqual(self.client.put(path, params=params, json=body).status_code, 409)
            self.client.put(chat + "/local-only", params=params, json=lock).raise_for_status()
            self.assertEqual(self.client.put(path, params=params, json={**body, "reply": ""}).status_code, 409)
            session.init_db()
            scope = {**params, "project_id": project} if params else {}
            route = self.client.get(chat + "/route", params=scope).json()
            self.assertTrue(route["localOnly"])
            self.assertFalse(route["exists"])
            self.client.put(path, params=params, json=body).raise_for_status()
            self.assertTrue(self.client.get(chat, params=params).json()["localOnly"])
            other = {} if params else self.coding
            self.assertEqual(self.client.get(chat, params=other).status_code, 404)

    def test_llama_cpp_coding_requires_the_verified_project_on_every_save(self):
        project = self.coding_project("Local")
        other = self.coding_project("Other")
        chat, turn = f"{self.chats}/{uuid4()}", str(uuid4())
        route = f"{chat}/turns/{turn}/llama-cpp"
        body = {**self.body, "connection": "llama-cpp", "model": str(uuid4())}
        self.assertEqual(self.client.put(route, params=self.coding, json=body).status_code, 409)
        self.client.put(route, params=self.coding, json={**body, "projectId": project}).raise_for_status()
        next_turn = f"{chat}/turns/{uuid4()}/llama-cpp"
        followup = {**body, "previousTurnId": turn}
        changed = {**followup, "projectId": project, "model": str(uuid4())}
        for wrong in (None, other):
            result = self.client.put(next_turn, params=self.coding, json={**changed, "projectId": wrong})
            self.assertEqual(result.status_code, 409)
        self.client.put(next_turn, params=self.coding, json=changed).raise_for_status()
        loaded = self.client.get(chat, params=self.coding).json()
        self.assertEqual((loaded["model"], loaded["projectId"]), (changed["model"], project))
        self.assertTrue(loaded["localOnly"])
        self.assertEqual([item["model"] for item in loaded["exchanges"]], [body["model"], changed["model"]])
        self.assertEqual(self.client.get(chat).status_code, 404)

    def test_coding_switches_local_categories_and_restores_latest_model_in_project(self):
        project = self.coding_project("Local")
        chat = f"{self.chats}/{uuid4()}"
        expected = []
        previous = None
        for category in ("llama-cpp", "llama-cpp-uncensored", "llama-cpp"):
            turn, model = str(uuid4()), str(uuid4())
            selection = {"connection": category, "projectId": project, "previousTurnId": previous}
            self.client.put(chat + "/local-only", params=self.coding, json=selection).raise_for_status()
            path = f"{chat}/turns/{turn}/llama-cpp"
            body = {**self.body, **selection, "model": model}
            saved = self.client.put(path, params=self.coding, json=body).raise_for_status().json()
            session.init_db()
            loaded = self.client.get(chat, params=self.coding).raise_for_status().json()
            summary, = self.client.get(self.chats, params=self.coding).json()["chats"]
            for record in (saved, loaded, summary):
                self.assertTrue(record["localOnly"])
                self.assertEqual((record["connection"], record["model"]), (category, model))
            self.assertEqual(loaded["projectId"], project)
            expected.append((turn, category, model))
            self.assertEqual([(t["id"], t["connection"], t["model"]) for t in loaded["exchanges"]], expected)
            previous = turn
        with self.db:
            self.db.execute("DELETE FROM desktop_local_only")
        self.assertEqual(self.client.get(chat, params=self.coding).status_code, 404)

    def test_codex_api_turns_keep_thread_history_without_an_account_or_api_title(self):
        project = self.coding_project("API")
        chat, turn = f"{self.chats}/{uuid4()}", str(uuid4())
        route = f"{chat}/turns/{turn}/codex-api"
        first = {**self.body, "projectId": project, "mode": "codex", "connection": "openai-api",
                 "codexThreadId": str(uuid4()), "effort": "medium"}
        saved = self.client.put(route, params=self.coding, json=first).json()
        self.assertFalse(saved["needs_title"])
        self.assertEqual(saved["connection"], "openai-api")
        self.client.put(route, params=self.coding, json=first).raise_for_status()
        with patch.object(desktop_chats, "read_openai_key") as key:
            title = self.client.post(chat + "/title", params=self.coding, json={"turn_id": turn})
            self.assertEqual(title.json(), {"title": saved["title"]})
            key.assert_not_called()
        next_turn = f"{chat}/turns/{uuid4()}"
        second = {**first, "previousTurnId": turn, "previousCodexThreadId": first["codexThreadId"],
                  "codexThreadId": str(uuid4()), "reply": "Next", "effort": "high", "model": "gpt-6-sol"}
        for change in ({"previousTurnId": str(uuid4())},
                       {"previousCodexThreadId": str(uuid4())}, {"codexThreadId": first["codexThreadId"]}):
            result = self.client.put(next_turn + "/codex-api", params=self.coding, json={**second, **change})
            self.assertEqual(result.status_code, 409)
        plan = {**second, "connection": "chatgpt", "accountKey": self.plan["accountKey"]}
        self.assertEqual(self.client.put(next_turn + "/chatgpt", params=self.coding, json=plan).status_code, 409)
        self.client.put(next_turn + "/codex-api", params=self.coding, json=second).raise_for_status()
        session.init_db()
        self.assertEqual(self.client.get(chat).status_code, 404)
        loaded = self.client.get(chat, params=self.coding).json()
        self.assertEqual(loaded["codexThreadId"], second["codexThreadId"])
        self.assertEqual(loaded["model"], second["model"])
        self.assertEqual([item["model"] for item in loaded["exchanges"]], [first["model"], second["model"]])
        self.assertEqual(loaded["mode"], "codex")
        self.assertNotIn("accountKey", loaded)
        self.assertEqual([item["reply"] for item in loaded["exchanges"]], ["First", "Next"])
        self.assertEqual([item["effort"] for item in loaded["exchanges"]], ["medium", "high"])

    def test_codex_api_requires_coding_project_completed_turn_and_unlocked_chat(self):
        project = self.coding_project("API")
        chat = f"{self.chats}/{uuid4()}"
        path = f"{chat}/turns/{uuid4()}"
        route = path + "/codex-api"
        body = {**self.body, "projectId": project, "connection": "openai-api", "mode": "codex",
                "codexThreadId": str(uuid4())}
        self.assertEqual(self.client.put(route, json=body).status_code, 422)
        self.assertEqual(self.client.put(route, params={"workspace": "chat"}, json=body).status_code, 422)
        self.assertEqual(self.client.put(path, params=self.coding, json=body).status_code, 409)
        for change in ({"connection": "chatgpt"}, {"accountKey": self.plan["accountKey"]}, {"mode": "chat"}):
            self.assertEqual(self.client.put(route, params=self.coding, json={**body, **change}).status_code, 400)
        for change in ({"projectId": None}, {"reply": " "}, {"model": None}, {"codexThreadId": None}):
            self.assertEqual(self.client.put(route, params=self.coding, json={**body, **change}).status_code, 409)
        lock = {"projectId": project, "connection": "llama-cpp-uncensored"}
        self.client.put(chat + "/local-only", params=self.coding, json=lock).raise_for_status()
        self.assertEqual(self.client.put(route, params=self.coding, json=body).status_code, 409)
        self.assertEqual(self.client.get(self.chats, params=self.coding).json()["chats"], [])

    def test_coding_requires_a_current_project_before_sending_and_saving(self):
        chat = f"{self.chats}/{uuid4()}"
        turn = f"{chat}/turns/{uuid4()}/chatgpt"
        home = self.client.post("/api/desktop/projects", json={"name": "Home"}).json()["id"]
        work = self.coding_project("Work")
        params = {**self.coding, "project_id": work}
        self.assertEqual(self.client.get(chat + "/route", params=params).json(),
                         {"exists": False, "localOnly": False, "projectId": work})
        self.assertEqual(self.client.delete(f"/api/desktop/projects/{work}", params=self.coding).status_code, 200)
        for project, status in ((None, 409), (home, 404), (work, 404)):
            params = {**self.coding, "project_id": project} if project else self.coding
            body = {**self.codex, "projectId": project} if project else self.codex
            self.assertEqual(self.client.get(chat + "/route", params=params).status_code, status)
            self.assertEqual(self.client.put(turn, params=self.coding, json=body).status_code, status)
        self.assertEqual(self.client.get(self.chats, params=self.coding).json()["chats"], [])

    def test_coding_project_deletion_cannot_orphan_active_or_archived_chats(self):
        work = self.coding_project("Work")
        project = f"/api/desktop/projects/{work}"
        chat = f"{self.chats}/{uuid4()}"
        turn = f"{chat}/turns/{uuid4()}/chatgpt"
        body = {**self.codex, "projectId": work}
        self.assertEqual(self.client.put(turn, params=self.coding, json=body).status_code, 200)
        self.assertEqual(self.client.delete(project, params=self.coding).status_code, 409)
        self.assertTrue(self.client.patch(chat, params=self.coding, json={"archived": True}).json()["archived"])
        self.assertEqual(self.client.delete(project, params=self.coding).status_code, 409)
        self.assertEqual(self.client.get(chat, params=self.coding).json()["projectId"], work)
        self.assertEqual(self.client.delete(chat, params=self.coding).status_code, 200)
        self.assertEqual(self.client.delete(project, params=self.coding).status_code, 200)

    def test_codex_history_and_projects_follow_the_saved_workspace(self):
        projects = "/api/desktop/projects"
        home = self.client.post(projects, json={"name": "Home"}).json()["id"]
        work = self.coding_project("Work")
        other = self.coding_project("Other")
        legacy, chat = f"{self.chats}/{uuid4()}", f"{self.chats}/{uuid4()}"
        old = {**self.codex, "codexThreadId": str(uuid4()), "reply": "Legacy"}
        self.assertEqual(self.client.put(f"{legacy}/turns/{uuid4()}/chatgpt", json=old).status_code, 200)
        turn = str(uuid4())
        route = f"{chat}/turns/{turn}/chatgpt"
        wrong = {**self.codex, "projectId": home}
        self.assertEqual(self.client.put(route, params=self.coding, json=wrong).status_code, 404)
        first = {**self.codex, "projectId": work}
        self.assertEqual(self.client.put(route, params=self.coding, json=first).json()["projectId"], work)
        params = {**self.coding, "project_id": work}
        self.assertTrue(self.client.get(chat + "/route", params=params).json()["exists"])
        self.assertEqual(self.client.patch(chat, params=self.coding, json={"projectId": home}).status_code, 404)
        self.assertEqual(self.client.patch(chat, params=self.coding, json={"projectId": None}).status_code, 409)
        moved = self.client.patch(chat, params=self.coding, json={"projectId": other})
        self.assertEqual(moved.json()["projectId"], other)
        self.assertEqual(self.client.get(chat + "/route", params=params).status_code, 409)
        second = {**self.codex, "previousTurnId": turn, "previousCodexThreadId": first["codexThreadId"],
                  "codexThreadId": str(uuid4()), "reply": "Second"}
        followup = f"{chat}/turns/{uuid4()}/chatgpt"
        for project, status in ((None, 409), (work, 409), (home, 404)):
            body = {**second, "projectId": project}
            self.assertEqual(self.client.put(followup, params=self.coding, json=body).status_code, status)
        second["projectId"] = other
        second["model"] = "gpt-6-sol"
        wrong_account = {**second, "accountKey": str(uuid4())}
        self.assertEqual(self.client.put(followup, params=self.coding, json=wrong_account).status_code, 409)
        self.assertEqual(self.client.put(followup, params=self.coding, json=second).status_code, 200)
        changed = {**second, "model": first["model"]}
        self.assertEqual(self.client.put(followup, params=self.coding, json=changed).status_code, 409)
        session.init_db()
        for scope, expected in (({}, legacy), ({"workspace": "chat"}, legacy), (self.coding, chat)):
            summary, = self.client.get(self.chats, params=scope).json()["chats"]
            self.assertEqual(f"{self.chats}/{summary['id']}", expected)
        loaded = self.client.get(chat, params=self.coding).json()
        self.assertEqual(loaded["projectId"], other)
        self.assertEqual(loaded["model"], second["model"])
        self.assertEqual([item["model"] for item in loaded["exchanges"]], [first["model"], second["model"]])
        self.assertEqual([item["reply"] for item in loaded["exchanges"]], ["First", "Second"])
        self.assertEqual(loaded["codexThreadId"], second["codexThreadId"])
        self.assertEqual(self.client.delete(chat, params=self.coding).status_code, 200)
        self.assertEqual(self.client.get(chat, params=self.coding).status_code, 404)
        session.init_db()
        self.assertEqual(self.client.delete(chat, params=self.coding).status_code, 200)
        self.assertEqual(self.client.delete(chat).status_code, 404)
        self.assertEqual(self.client.get(chat + "/route").status_code, 404)
        self.assertEqual(self.client.put(followup, json=second).status_code, 404)
        self.assertEqual(self.client.put(followup, params=self.coding, json=second).status_code, 410)
        self.assertEqual(self.client.get(legacy).json()["exchanges"][0]["reply"], "Legacy")

    def test_move_to_coding_preserves_the_chat_and_leaves_project_context_behind(self):
        projects = "/api/desktop/projects"
        home = self.client.post(projects, json={"name": "Home"}).json()["id"]
        work = self.coding_project("Work")
        source = f"{projects}/{home}/context"
        destination = f"{projects}/{work}/context"
        self.client.patch(source, json={"instructions": "Private instructions"})
        file = {"name": "plan.txt", "mime": "text/plain", "data": "YWJj"}
        context = self.client.post(source + "/files", json={"attachments": [file]}).json()
        document = {"title": "Plan", "content": "Private document"}
        self.client.post(f"{projects}/{home}/documents", json=document).raise_for_status()

        chat = f"{self.chats}/{uuid4()}"
        first_id, second_id = str(uuid4()), str(uuid4())
        first = {**self.codex, "projectId": home}
        second = {**first, "previousTurnId": first_id, "previousCodexThreadId": first["codexThreadId"],
                  "codexThreadId": str(uuid4()), "reply": "Second"}
        for turn_id, body in ((first_id, first), (second_id, second)):
            self.client.put(f"{chat}/turns/{turn_id}/chatgpt", json=body).raise_for_status()
        summary = self.client.patch(chat, json={"archived": True, "pinned": True, "title": "Task"}).json()
        history = self.client.get(chat).json()
        threads = self.db.execute("SELECT * FROM desktop_codex_threads ORDER BY message_id").fetchall()

        move = chat + "/move-to-coding"
        moved = self.client.post(move, json={"projectId": work})
        self.assertEqual(moved.json(), {**summary, "projectId": work})
        self.assertEqual(self.client.post(move, json={"projectId": work}).status_code, 404)
        session.init_db()
        self.assertEqual(self.client.get(chat).status_code, 404)
        self.assertEqual(self.client.get(self.chats).json()["chats"], [])
        self.assertEqual(self.client.get(self.chats, params=self.coding).json()["chats"], [moved.json()])
        self.assertEqual(self.client.get(chat, params=self.coding).json(), {**history, "projectId": work})
        self.assertEqual(self.db.execute("SELECT * FROM desktop_codex_threads ORDER BY message_id").fetchall(), threads)
        self.assertEqual(self.client.get(source).json(), context)
        self.assertEqual(self.client.get(destination, params=self.coding).json(), {"instructions": "", "files": []})
        self.assertEqual(self.client.get(f"{projects}/{work}/documents", params=self.coding).json()["documents"], [])
        self.assertEqual(len(self.client.get(f"{projects}/{home}/documents").json()["documents"]), 1)
        followup = f"{chat}/turns/{uuid4()}/chatgpt"
        third = {**second, "previousTurnId": second_id, "previousCodexThreadId": second["codexThreadId"],
                 "codexThreadId": str(uuid4()), "projectId": work}
        self.assertEqual(self.client.put(followup, json=third).status_code, 404)
        self.assertEqual(self.client.put(followup, params=self.coding, json=third).status_code, 200)

    def test_invalid_moves_do_not_change_either_workspace(self):
        home = self.client.post("/api/desktop/projects", json={"name": "Home"}).json()["id"]
        work = self.coding_project("Work")
        chat, regular = f"{self.chats}/{uuid4()}", f"{self.chats}/{uuid4()}"
        for path, body in ((chat, self.codex), (regular, self.plan)):
            self.client.put(f"{path}/turns/{uuid4()}/chatgpt", json=body).raise_for_status()
        before = list(self.db.iterdump())
        move = chat + "/move-to-coding"
        for body, status in (({}, 422), ({"projectId": None}, 422), ({"projectId": home}, 404),
                             ({"projectId": str(uuid4())}, 404), ({"projectId": work, "title": "Unexpected"}, 422)):
            self.assertEqual(self.client.post(move, json=body).status_code, status)
        target = {"projectId": work}
        self.assertEqual(self.client.post(move, params=self.coding, json=target).status_code, 422)
        self.assertEqual(self.client.post(regular + "/move-to-coding", json=target).status_code, 409)
        self.assertEqual(self.client.post(f"{self.chats}/{uuid4()}/move-to-coding", json=target).status_code, 404)
        self.assertEqual(list(self.db.iterdump()), before)

    def test_unsaved_local_only_draft_is_reserved_for_chat(self):
        chat = f"{self.chats}/{uuid4()}"
        lock = chat + "/local-only"
        self.assertEqual(self.client.put(lock, params=self.coding, json={}).status_code, 409)
        self.assertEqual(self.client.put(lock, json={}).status_code, 200)
        session.init_db()
        self.assertEqual(self.client.get(chat + "/route", params=self.coding).status_code, 404)
        self.assertEqual(self.client.delete(chat, params=self.coding).status_code, 404)
        turn = f"{chat}/turns/{uuid4()}/chatgpt"
        self.assertEqual(self.client.put(turn, params=self.coding, json=self.codex).status_code, 404)
        self.assertEqual(self.client.get(chat + "/route").json(), {"exists": False, "localOnly": True})

    def test_legacy_coding_history_is_read_only_and_keeps_models_and_project(self):
        project = self.coding_project("Work")
        chat_id, turn = str(uuid4()), str(uuid4())
        chat = f"{self.chats}/{chat_id}"
        turns = [(str(uuid4()), "ollama", "tiny"), (turn, "ollama", "other")]
        seed_history(self.db, chat_id, turns, workspace="coding", project=project)
        session.init_db()
        self.assertEqual(self.client.get(chat).status_code, 404)
        loaded = self.client.get(chat, params=self.coding).json()
        self.assertEqual(loaded["model"], "other")
        self.assertEqual(loaded["projectId"], project)
        self.assertEqual([item["model"] for item in loaded["exchanges"]], ["tiny", "other"])
        next_turn = f"{chat}/turns/{uuid4()}"
        previous = {"previousTurnId": turn, "projectId": project}
        for suffix, body in [("/chatgpt", self.codex),
                             ("/llama-cpp", {**self.body, "connection": "llama-cpp", "model": str(uuid4())})]:
            result = self.client.put(next_turn + suffix, params=self.coding, json={**body, **previous})
            self.assertEqual(result.status_code, 409)
        lock = {**previous, "connection": "ollama-uncensored"}
        self.assertEqual(self.client.put(chat + "/local-only", params=self.coding, json=lock).status_code, 422)
        self.assertEqual(self.client.get(chat, params=self.coding).json(), loaded)

    def test_coding_uncensored_lock_saves_and_history_are_local_and_project_bound(self):
        work = self.coding_project("Work")
        other = self.coding_project("Other")
        home = self.client.post("/api/desktop/projects", json={"name": "Home"}).json()["id"]
        chat, turn_id = f"{self.chats}/{uuid4()}", str(uuid4())
        lock = chat + "/local-only"
        first = f"{chat}/turns/{turn_id}/llama-cpp"
        selection = {"connection": "llama-cpp-uncensored", "projectId": work}
        body = {**self.body, **selection, "model": str(uuid4())}
        self.assertEqual(self.client.put(first, params=self.coding, json=body).status_code, 409)
        for project, status in ((None, 409), (home, 404)):
            request = {**selection, "projectId": project}
            self.assertEqual(self.client.put(lock, params=self.coding, json=request).status_code, status)
        self.assertFalse(self.client.get(chat + "/route").json()["localOnly"])
        self.client.put(lock, params=self.coding, json=selection).raise_for_status()
        session.init_db()
        self.assertEqual(self.client.get(chat + "/route").status_code, 404)
        self.assertEqual(self.client.put(first, json=body).status_code, 404)
        params = {**self.coding, "project_id": work}
        self.assertEqual(self.client.get(chat + "/route", params=params).json(),
                         {"exists": False, "localOnly": True, "projectId": work})
        cloud = f"{chat}/turns/{uuid4()}/chatgpt"
        codex = {**self.codex, "projectId": work}
        self.assertEqual(self.client.put(cloud, params=self.coding, json=codex).status_code, 409)
        for bad, status in (({"projectId": home}, 404), ({"projectId": None}, 409)):
            self.assertEqual(self.client.put(first, params=self.coding, json={**body, **bad}).status_code, status)
        self.client.put(first, params=self.coding, json=body).raise_for_status()
        follow = {**selection, "previousTurnId": turn_id}
        second = f"{chat}/turns/{uuid4()}/llama-cpp"
        for path, data in ((lock, follow), (second, {**body, **follow})):
            for change in ({"projectId": other}, {"previousTurnId": str(uuid4())}):
                self.assertEqual(self.client.put(path, params=self.coding, json={**data, **change}).status_code, 409)
        self.client.put(lock, params=self.coding, json=follow).raise_for_status()
        reply = {**body, **follow, "reply": "Second", "model": str(uuid4())}
        self.client.put(second, params=self.coding, json=reply).raise_for_status()
        self.assertEqual(self.client.put(second, params=self.coding, json={**reply, "model": body["model"]}).status_code, 409)
        session.init_db()
        saved = self.client.get(chat, params=self.coding).json()
        self.assertTrue(saved["localOnly"])
        self.assertEqual(saved["model"], reply["model"])
        self.assertEqual([item["model"] for item in saved["exchanges"]], [body["model"], reply["model"]])
        self.assertEqual(saved["projectId"], work)
        self.assertEqual(saved["connection"], "llama-cpp-uncensored")
        self.assertEqual([item["reply"] for item in saved["exchanges"]], ["First", "Second"])
        self.assertEqual(self.client.get(chat).status_code, 404)
        self.assertEqual(self.client.put(cloud, params=self.coding, json=codex).status_code, 409)

    def test_unknown_scope_and_unsupported_coding_saves_are_rejected(self):
        turn = f"{self.chats}/{uuid4()}/turns/{uuid4()}"
        invalid = {"workspace": "unknown"}
        self.assertEqual(self.client.get(self.chats, params=invalid).status_code, 422)
        self.assertEqual(self.client.put(turn, params=invalid, json=self.body).status_code, 422)
        for suffix, body in (("", self.body), ("/chatgpt", self.plan)):
            self.assertEqual(self.client.put(turn + suffix, params=self.coding, json=body).status_code, 409)
        self.assertEqual(self.db.execute("SELECT count(*) FROM conversations").fetchone()[0], 0)

    def test_foreign_chat_requests_return_not_found_without_mutating_history(self):
        read_key = self.enterContext(patch.object(desktop_chats, "read_openai_key"))
        self.enterContext(patch.object(desktop_chats, "generate_chat_title"))
        image = {"mime": "image/png", "name": "plan.png", "data": "iVBORw0KGgo="}
        for owner, foreign, suffix, body in (
            ({"workspace": "chat"}, self.coding, "", {**self.body, "attachments": [image]}),
            (self.coding, {}, "/chatgpt", {**self.codex, "projectId": self.coding_project("Work")}),
        ):
            chat, turn_id = f"{self.chats}/{uuid4()}", str(uuid4())
            turn = f"{chat}/turns/{turn_id}"
            self.assertEqual(self.client.put(turn + suffix, params=owner, json=body).status_code, 200)
            if not suffix:
                self.assertEqual(self.client.get(turn + "/images/0").status_code, 200)
            before = list(self.db.iterdump())
            binding = {"previousTurnId": turn_id, "accountKey": self.plan["accountKey"]}
            for method, path, payload in (
                ("GET", chat, None), ("GET", chat + "/route", None), ("GET", turn + "/images/0", None),
                ("PUT", turn + suffix, body), ("PUT", chat + "/local-only", binding),
                ("PATCH", chat, {"title": "Changed", "archived": True, "pinned": True}),
                ("POST", turn + "/branch", self.body), ("POST", chat + "/bind-chatgpt", binding),
                ("POST", chat + "/title", {"turn_id": turn_id}), ("DELETE", chat, None),
            ):
                with self.subTest(owner=owner, method=method, path=path):
                    response = self.client.request(method, path, params=foreign, json=payload)
                    self.assertEqual(response.status_code, 404)
            self.assertEqual(list(self.db.iterdump()), before)
        read_key.assert_not_called()

    def test_ask_rejects_coding_history_even_with_an_api_model(self):
        chat, turn = str(uuid4()), str(uuid4())
        path = f"{self.chats}/{chat}/turns/{turn}"
        self.assertEqual(self.client.put(path, json={**self.body, "reply": ""}).status_code, 200)
        conversation_repository.save_summary(chat, "old", "Private")
        self.assertEqual(conversation_repository.get_summary(chat, "old"), "Private")
        with self.db:
            self.db.execute("UPDATE conversations SET desktop_workspace = 'coding' WHERE desktop_id = ?", (chat,))
        self.assertIsNone(conversation_repository.get_summary(chat, "old"))
        conversation_repository.save_summary(chat, "new", "Unexpected")
        self.assertEqual(self.db.execute("SELECT count(*) FROM desktop_chat_summaries").fetchone()[0], 1)
        request = {"chat_id": chat, "turn_id": turn, "question": self.body["question"], "model": self.body["model"]}
        with patch.object(ask, "read_openai_key") as key, patch.object(ask.chat_service, "reply_events") as provider:
            self.assertEqual(self.client.post("/api/ask", json={"question": "Hi", **self.coding}).status_code, 404)
            for params in ({}, self.coding):
                self.assertEqual(self.client.post("/api/ask", params=params, json=request).status_code, 404)
            key.assert_not_called()
            provider.assert_not_called()
