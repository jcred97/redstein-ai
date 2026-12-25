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

from app.api import desktop_chats
from app.db import conversation_repository, session


def image_png(channels=3, side=1024):
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    header = struct.pack(">IIBBBBB", side, side, 8, 6 if channels == 4 else 2, 0, 0, 0)
    pixels = bytes(side * (1 + side * channels))
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(pixels)) + chunk(b"IEND", b"")
    return base64.b64encode(data).decode("ascii")


class OpenAIImageStorageTests(unittest.TestCase):
    def setUp(self):
        self.db = self.enterContext(closing(sqlite3.connect(":memory:", check_same_thread=False)))
        self.db.row_factory = sqlite3.Row
        for module in (session, conversation_repository):
            self.enterContext(patch.object(module, "get_connection", return_value=self.db))
        session.init_db()
        app = FastAPI()
        app.include_router(desktop_chats.router)
        self.client = self.enterContext(TestClient(app))
        self.chat = f"/api/desktop/chats/{uuid4()}"
        self.turn = str(uuid4())
        self.path = f"{self.chat}/turns/{self.turn}"
        self.body = {"question": "Draw a fox", "reply": "Created a fox.", "model": "gpt-6-luna"}
        self.image = {**self.body, "replyImage": image_png()}

    def test_save_retry_load_and_delete_are_scoped_to_the_original_reply(self):
        for _ in range(2):
            result = self.client.put(self.path, json=self.image).raise_for_status().json()
            self.assertTrue(result["replyImage"])
            self.assertFalse(result["needs_title"])
        with patch.object(desktop_chats, "read_openai_key") as key:
            self.client.post(self.chat + "/title", json={"turn_id": self.turn}).raise_for_status()
            key.assert_not_called()
        for changed in (self.body, {**self.image, "replyImage": image_png(4)},
                        {**self.image, "model": "other"}, {**self.image, "reply": "Different"}):
            self.assertEqual(self.client.put(self.path, json=changed).status_code, 409)
        session.init_db()
        exchange, = self.client.get(self.chat).json()["exchanges"]
        self.assertIs(exchange["replyImage"], True)
        self.assertNotIn("attachments", exchange)
        self.assertNotIn(self.image["replyImage"], str(exchange))
        result = self.client.get(self.path + "/image")
        self.assertEqual(result.json(), {"image": self.image["replyImage"]})
        self.assertEqual(result.headers["Cache-Control"], "no-store")
        self.assertEqual(self.client.get(self.path + "/images/0").status_code, 404)
        self.assertEqual(self.client.get(self.path + "/image?workspace=coding").status_code, 404)
        self.client.delete(self.chat).raise_for_status()
        self.assertEqual(self.client.get(self.path + "/image").status_code, 404)
        self.assertEqual(self.db.execute("SELECT count(*) FROM desktop_attachments").fetchone()[0], 0)

    def test_followup_requires_current_turn_and_branch_copies_only_prior_images(self):
        self.client.put(self.path, json=self.body).raise_for_status()
        next_id = str(uuid4())
        next_path = f"{self.chat}/turns/{next_id}"
        for stale in (None, str(uuid4())):
            response = self.client.put(next_path, json={**self.image, "previousTurnId": stale})
            self.assertEqual(response.status_code, 409)
        body = {**self.image, "previousTurnId": self.turn, "replyImage": image_png(4)}
        result = self.client.put(next_path, json=body).raise_for_status().json()
        self.assertFalse(result["needs_title"])
        final = f"{self.chat}/turns/{uuid4()}"
        self.client.put(final, json=self.body).raise_for_status()
        branch = self.client.post(final + "/branch", json={"question": "What next?", "model": self.body["model"]})
        copied = branch.raise_for_status().json()
        self.assertTrue(copied["exchanges"][1]["replyImage"])
        self.client.delete(self.chat).raise_for_status()
        url = f"/api/desktop/chats/{copied['id']}/turns/{next_id}/image"
        self.assertEqual(self.client.get(url).json(), {"image": body["replyImage"]})

    def test_reject_invalid_wrong_size_incomplete_and_cross_provider_saves(self):
        for invalid in ("invalid", image_png(side=512), self.image["replyImage"][:-8], "A" * 8388612):
            response = self.client.put(self.path, json={**self.image, "replyImage": invalid})
            self.assertEqual(response.status_code, 422)
        self.assertEqual(self.client.put(self.path, json={**self.image, "reply": ""}).status_code, 409)
        self.assertEqual(self.client.put(self.path + "?workspace=coding", json=self.image).status_code, 409)
        plan = {**self.body, "connection": "chatgpt", "accountKey": str(uuid4())}
        response = self.client.put(self.path + "/chatgpt", json={**plan, "replyImage": self.image["replyImage"]})
        self.assertEqual(response.status_code, 409)
        self.assertEqual(self.client.get(self.chat).status_code, 404)
        self.client.put(self.path + "/chatgpt", json=plan).raise_for_status()
        response = self.client.put(f"{self.chat}/turns/{uuid4()}", json={**self.image, "previousTurnId": self.turn})
        self.assertEqual(response.status_code, 409)

    def test_local_lock_blocks_openai_images(self):
        self.client.put(self.chat + "/local-only", json={}).raise_for_status()
        self.assertEqual(self.client.put(self.path, json=self.image).status_code, 409)
        self.assertEqual(self.client.get(self.path + "/image").status_code, 404)
