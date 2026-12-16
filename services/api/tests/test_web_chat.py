import json
import sqlite3
import unittest
from contextlib import closing
from unittest.mock import patch

import httpx
from fastapi import FastAPI

from app.api import chat
from app.db import session


class WebChatTests(unittest.IsolatedAsyncioTestCase):
    async def test_omitting_history_restores_the_last_ten_saved_messages_once_per_request(self):
        db = self.enterContext(closing(sqlite3.connect(":memory:")))
        db.row_factory = sqlite3.Row
        for module in (session, chat):
            self.enterContext(patch.object(module, "get_connection", return_value=db))
        session.init_db()
        app = FastAPI()
        app.include_router(chat.router)
        client = await self.enterAsyncContext(
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")
        )
        ollama = self.enterContext(patch.object(httpx.AsyncHTTPTransport, "handle_async_request"))
        history = []
        questions = ["Our code is mango", "What is our code?", "Repeat it", "Four", "Five", "Six", "Seven"]
        for index, question in enumerate(questions, start=1):
            reply = f"Reply {index}"
            ollama.return_value = httpx.Response(200, json={"message": {"content": reply}})
            response = await client.post("/api/chat", json={"message": question})
            self.assertEqual(response.json(), {"reply": reply})
            messages = json.loads(ollama.await_args.args[0].content)["messages"]
            current = {"role": "user", "content": question}
            self.assertEqual(messages[0]["role"], "system")
            self.assertEqual(messages[1:], [*history[-10:], current])
            history.extend([current, {"role": "assistant", "content": reply}])
