import base64
import sqlite3
import unittest
from contextlib import closing
from unittest.mock import patch
from uuid import UUID, uuid4

import httpx
from fastapi import FastAPI

from app.api import desktop_chats
from app.db import conversation_repository as chats, session


def document(name: str):
    return {"name": name, "mime": "text/plain", "data": base64.b64encode(name.encode()).decode()}


class AttachmentStorageTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.db = self.enterContext(closing(sqlite3.connect(":memory:", check_same_thread=False)))
        self.db.row_factory = sqlite3.Row
        for module in (session, chats):
            self.enterContext(patch.object(module, "get_connection", return_value=self.db))
        session.init_db()
        app = FastAPI()
        app.include_router(desktop_chats.router)
        self.client = await self.enterAsyncContext(
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")
        )
        self.chat, self.turn = uuid4(), uuid4()
        self.url = f"/api/desktop/chats/{self.chat}/turns/{self.turn}"
        self.files = [document("notes.txt"), document("other.txt")]
        self.body = {"question": "Compare", "model": "gpt-6-luna"}

    async def test_question_and_completed_reply_retries_keep_staged_files_until_delete(self):
        payload = {**self.body, "reply": "", "attachments": self.files}
        expected = [{"name": file["name"], "mime": file["mime"], "size": 9} for file in self.files]
        for _ in range(2):
            result = await self.client.put(self.url, json=payload)
            self.assertEqual(result.json()["attachments"], expected)
        for files in ([], self.files[::-1], [document("new.txt")]):
            result = await self.client.put(self.url, json={**payload, "attachments": files})
            self.assertEqual(result.status_code, 409)
        for _ in range(2):
            result = await self.client.put(self.url, json={**self.body, "reply": "Answer"})
            self.assertEqual(result.json()["attachments"], expected)
        session.init_db()
        self.assertEqual(chats.open_chat(self.chat)[0]["attachments"], expected)
        self.assertEqual(chats.turn_attachments(self.chat, self.turn), self.files)
        self.assertEqual(chats.turn_attachments(uuid4(), self.turn), [])
        self.assertEqual(chats.turn_attachments(self.chat, uuid4()), [])
        chats.delete_chat(self.chat)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM desktop_attachments").fetchone()[0], 0)

    async def test_images_are_scoped_to_chat_turn_and_original_file_position(self):
        images = [
            {"name": "a.png", "mime": "image/png", "data": base64.b64encode(b"\x89PNG\r\n\x1a\n").decode()},
            {"name": "b.jpg", "mime": "image/jpeg", "data": base64.b64encode(b"\xff\xd8\xff").decode()},
            {"name": "c.webp", "mime": "image/webp", "data": base64.b64encode(b"RIFF1234WEBP").decode()},
        ]
        payload = {**self.body, "reply": "", "attachments": [document("notes.txt"), *images]}
        self.assertEqual((await self.client.put(self.url, json=payload)).status_code, 200)
        for position, image in enumerate(images, start=1):
            response = await self.client.get(f"{self.url}/images/{position}")
            self.assertEqual(response.json(), {"mime": image["mime"], "data": image["data"]})
            self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertEqual((await self.client.get(self.url + "/images/0")).status_code, 404)
        url = self.url + "/images/1"
        for identifier in (self.chat, self.turn):
            other_url = url.replace(str(identifier), str(uuid4()))
            self.assertEqual((await self.client.get(other_url)).status_code, 404)
        branch = (await self.client.post(self.url + "/branch", json=self.body)).json()
        chats.delete_chat(self.chat)
        self.assertEqual((await self.client.get(url)).status_code, 404)
        branch_url = f"/api/desktop/chats/{branch['id']}/turns/{branch['exchanges'][0]['id']}/images/1"
        self.assertEqual((await self.client.get(branch_url)).json()["data"], images[0]["data"])

    async def test_branches_own_their_files_and_exclude_later_turns(self):
        first = uuid4()
        interrupted = uuid4()
        chats.save_turn(self.chat, first, "First", "One", None, self.files[:1])
        chats.save_turn(self.chat, interrupted, "Interrupted", "", None, [document("draft.txt")])
        chats.save_turn(self.chat, self.turn, "Selected", "Two", None, self.files)
        chats.save_turn(self.chat, uuid4(), "Later", "Three", None, [document("later.txt")])
        for changes, expected in [({}, self.files), ({"attachments": []}, []),
                                  ({"attachments": self.files[1:]}, self.files[1:])]:
            result = await self.client.post(self.url + "/branch", json={**self.body, **changes})
            branch = result.json()
            branch_id = UUID(branch["id"])
            earlier, selected = branch["exchanges"]
            self.assertEqual(earlier["attachments"], chats.open_chat(self.chat)[0]["attachments"])
            self.assertEqual(chats.turn_attachments(branch_id, first), self.files[:1])
            self.assertEqual(chats.turn_attachments(branch_id, interrupted), [])
            self.assertEqual(chats.turn_attachments(self.chat, interrupted), [document("draft.txt")])
            self.assertEqual(chats.turn_attachments(branch_id, UUID(selected["id"])), expected)
            self.assertEqual("attachments" in selected, bool(expected))
            self.assertNotIn("later.txt", result.text)
            chats.delete_chat(branch_id)
            self.assertEqual(chats.turn_attachments(self.chat, self.turn), self.files)

    async def test_invalid_files_cannot_create_chats_or_branches(self):
        payload = {**self.body, "attachments": [{**self.files[0], "data": "???"}]}
        result = await self.client.put(self.url, json={**payload, "reply": ""})
        self.assertEqual(result.status_code, 400)
        self.assertEqual(chats.list_chats(), [])
        chats.save_turn(self.chat, self.turn, "Selected", "Two", None)
        branch = await self.client.post(self.url + "/branch", json=payload)
        self.assertEqual(branch.status_code, 400)
        self.assertEqual(len(chats.list_chats()), 1)
