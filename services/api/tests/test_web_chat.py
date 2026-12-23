import json
import os
import sqlite3
import unittest
from contextlib import closing
from unittest.mock import patch

import httpx
from fastapi import FastAPI

from app.api import chat
from app.db import session


class WebChatTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        db = self.enterContext(closing(sqlite3.connect(":memory:")))
        db.row_factory = sqlite3.Row
        for module in (session, chat):
            self.enterContext(patch.object(module, "get_connection", return_value=db))
        session.init_db()
        app = FastAPI()
        app.include_router(chat.router)
        self.client = await self.enterAsyncContext(
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")
        )
        self.transport = self.enterContext(patch.object(httpx.AsyncHTTPTransport, "handle_async_request"))
        self.db = db
        self.enterContext(patch.dict(os.environ, {
            "REDSTEIN_LLAMA_PORT": "8111", "REDSTEIN_LLAMA_API_KEY": "fake", "REDSTEIN_LLAMA_MODEL": "",
        }))

    async def test_only_complete_authenticated_loopback_replies_are_saved(self):
        for port, key in [("", "fake"), ("65536", "fake"), ("8111", ""), ("8111@other", "fake")]:
            with patch.dict(os.environ, {"REDSTEIN_LLAMA_PORT": port, "REDSTEIN_LLAMA_API_KEY": key}):
                result = await self.client.post("/api/chat", json={"message": "Hello"})
                self.assertEqual(result.status_code, 503)
        self.transport.assert_not_awaited()
        for response in [
            httpx.Response(307, headers={"location": "https://other.invalid"}),
            httpx.Response(401, text="fake"),
            httpx.Response(200, json={"choices": [{"finish_reason": "length", "message": {"content": "Partial"}}]}),
        ]:
            self.transport.return_value = response
            result = await self.client.post("/api/chat", json={"message": "Hello"})
            self.assertEqual(result.status_code, 503)
            self.assertNotIn("fake", result.text)
        self.assertEqual(self.transport.await_count, 3)
        self.assertEqual(self.db.execute("SELECT count(*) FROM messages").fetchone()[0], 0)

    async def test_omitting_history_restores_the_last_ten_saved_messages_once_per_request(self):
        history = []
        questions = ["Our code is mango", "What is our code?", "Repeat it", "Four", "Five", "Six", "Seven"]
        for index, question in enumerate(questions, start=1):
            reply = f"Reply {index}"
            choice = {"finish_reason": "stop", "message": {"content": reply}}
            self.transport.return_value = httpx.Response(200, json={"choices": [choice]})
            response = await self.client.post("/api/chat", json={"message": question})
            self.assertEqual(response.json(), {"reply": reply})
            request = self.transport.await_args.args[0]
            self.assertEqual(str(request.url), "http://127.0.0.1:8111/v1/chat/completions")
            self.assertEqual(request.headers["Authorization"], "Bearer fake")
            payload = json.loads(request.content)
            self.assertEqual(payload["model"], "redstein-standard")
            self.assertFalse(payload["stream"])
            messages = payload["messages"]
            current = {"role": "user", "content": question}
            self.assertEqual(messages[0]["role"], "system")
            self.assertEqual(messages[1:], [*history[-10:], current])
            history.extend([current, {"role": "assistant", "content": reply}])
