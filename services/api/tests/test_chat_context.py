import asyncio
import json
import sqlite3
import unittest
from contextlib import closing
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import httpx
from fastapi import FastAPI, HTTPException
from starlette.requests import Request

from app.ai import chat_context, openai_client
from app.api import ask, desktop_chats
from app.db import conversation_repository, session
from app.services import chat_service


class ChatTitleTests(unittest.TestCase):
    def test_title_uses_luna_without_spending_the_title_budget_on_reasoning(self):
        response = httpx.Response(
            200, request=httpx.Request("POST", openai_client.OPENAI_URL),
            json={"choices": [{"message": {"content": "Team composition"}}]},
        )
        with patch.object(httpx, "post", return_value=response) as post:
            title = openai_client.generate_chat_title("test-key", "What should I pick?", "Support.")
        self.assertEqual(title, "Team composition")
        payload = post.call_args.kwargs["json"]
        self.assertEqual(payload["model"], "gpt-6-luna")
        self.assertEqual(payload["reasoning_effort"], "none")


class HistoryBudgetTests(unittest.IsolatedAsyncioTestCase):
    async def test_summary_covers_only_older_turns_and_keeps_latest_pair_verbatim(self):
        history = []
        for index in range(8):
            history.extend([
                {"role": "user", "content": f"Q{index}: " + "alpha " * 75},
                {"role": "assistant", "content": f"A{index}: " + "βeta " * 60},
            ])
        summary = AsyncMock(return_value="The user only plays support.")
        with patch.object(chat_context, "CHAT_CONTEXT_CHARACTERS", 4000), \
             patch.object(chat_context, "SUMMARY_RESERVE_CHARACTERS", 500), \
             patch.object(chat_context, "SUMMARY_CHUNK_CHARACTERS", 1800):
            updates = [item async for item in chat_context.prepare_history(history, "What should I pick?", summary)]
            result = updates[-1]

        self.assertIn("The user only plays support.", result[0]["content"])
        for call in summary.await_args_list:
            self.assertEqual(call.args[0]["model"], "gpt-6-luna")
            self.assertEqual(call.args[0]["reasoning"], {"effort": "none"})
        recent = result[1:]
        self.assertGreaterEqual(len(recent), 2)
        self.assertEqual(recent, history[-len(recent):])
        self.assertEqual(recent[0]["role"], "user")
        summary_inputs = " ".join(json.dumps(call.args[0]["input"], ensure_ascii=False)
                                  for call in summary.await_args_list)
        for older_message in history[:-len(recent)]:
            self.assertIn(older_message["content"].split(":")[0] + ":", summary_inputs)
        for recent_message in recent:
            self.assertNotIn(recent_message["content"].split(":")[0] + ":", summary_inputs)

    async def test_empty_history_starts_fresh_without_summarizing(self):
        summarize = AsyncMock()
        self.assertEqual([item async for item in chat_context.prepare_history([], "Hello", summarize)], [[]])
        summarize.assert_not_awaited()


class ActiveChatTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        connection = self.enterContext(closing(sqlite3.connect(":memory:", check_same_thread=False)))
        self.db = connection
        connection.row_factory = sqlite3.Row
        for module in (session, conversation_repository):
            self.enterContext(patch.object(module, "get_connection", return_value=connection))
        session.init_db()
        app = FastAPI()
        app.include_router(ask.router)
        app.include_router(desktop_chats.router)
        self.client = await self.enterAsyncContext(
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")
        )
        self.enterContext(patch.object(ask, "read_openai_key", return_value="test-key"))
        self.provider = self.enterContext(patch.object(httpx.AsyncHTTPTransport, "handle_async_request", new_callable=AsyncMock))
        self.provider.return_value = httpx.Response(200, json={
            "status": "completed",
            "output": [{"type": "message", "content": [{"type": "output_text", "text": "Verified"}]}],
        })

    def save(self, chat_id, question, reply=""):
        turn_id = uuid4()
        desktop_chats.save_turn(chat_id, turn_id, desktop_chats.DesktopTurn(question=question, reply=reply))
        return turn_id

    async def test_title_waits_for_a_reply_and_is_generated_once(self):
        chat = uuid4()
        turn = self.save(chat, "My question")
        path = f"/api/desktop/chats/{chat}/title"
        body = {"turn_id": str(turn)}
        with patch.object(desktop_chats, "read_openai_key", return_value="test-key"), \
                patch.object(desktop_chats, "generate_chat_title", return_value="New title") as generate:
            self.assertEqual((await self.client.post(path, json=body)).json(), {"title": "My question"})
            generate.assert_not_called()
            desktop_chats.save_turn(chat, turn, desktop_chats.DesktopTurn(question="My question", reply="Answer"))
            for _ in range(2):
                self.assertEqual((await self.client.post(path, json=body)).json(), {"title": "New title"})
            generate.assert_called_once_with("test-key", "My question", "Answer")

    async def test_provider_limit_keeps_standard_and_stream_error_formats(self):
        self.provider.return_value = httpx.Response(429)
        body = {"question": "Hello"}
        standard = await self.client.post("/api/ask", json=body)
        self.assertEqual(standard.status_code, 429)
        streamed = await self.client.post("/api/ask", json=body, headers={"Accept": ask.STREAM_TYPE})
        self.assertEqual(streamed.status_code, 200)
        self.assertEqual(streamed.json(), {"error": standard.json()["detail"]})

    async def test_disconnect_cancels_in_flight_standard_reply(self):
        started = asyncio.Event()
        cancelled = asyncio.Event()

        async def receive():
            await started.wait()
            return {"type": "http.disconnect"}

        async def pending_reply(*args):
            started.set()
            try:
                await asyncio.Future()
            finally:
                cancelled.set()

        request = Request({"type": "http", "headers": []}, receive=receive)
        with patch.object(openai_client, "request_text", side_effect=pending_reply):
            async with asyncio.timeout(5):
                with self.assertRaises(HTTPException) as caught:
                    await ask.ask_redstein(ask.AskRequest(question="Hi"), request)
        self.assertEqual(caught.exception.status_code, 499)
        self.assertTrue(cancelled.is_set())

    async def test_initial_model_survives_checkpoints_and_reopening(self):
        chat, turn = uuid4(), uuid4()
        path = f"/api/desktop/chats/{chat}"
        for update in [
            {"reply": "", "model": "gpt-6.2-sol"},
            {"reply": "Part"},
            {"reply": "Part two", "model": "gpt-6-luna"},
        ]:
            saved = await self.client.put(f"{path}/turns/{turn}", json={"question": "Hi", **update})
            self.assertEqual(saved.status_code, 200)
            opened = await self.client.get(path)
            self.assertEqual(opened.json()["exchanges"], [
                {"id": str(turn), "question": "Hi", "reply": update["reply"], "model": "gpt-6.2-sol"},
            ])
        self.assertIsNone(self.db.execute("SELECT desktop_model FROM messages WHERE role = 'assistant'").fetchone()[0])

    async def test_retry_reuses_unanswered_turn_but_allows_intentional_repeats(self):
        chat, turn = uuid4(), uuid4()
        path = f"/api/desktop/chats/{chat}"
        message = {"question": "Hi", "model": "gpt-6.2-sol"}
        request = {**message, "chat_id": str(chat), "turn_id": str(turn)}
        url = f"{path}/turns/{turn}"
        await self.client.put(url, json={**message, "reply": ""})
        self.provider.side_effect = httpx.ConnectError("offline")
        self.assertEqual((await self.client.post("/api/ask", json=request)).status_code, 502)
        self.provider.side_effect = None
        await self.client.put(url, json={**message, "reply": ""})
        result = await self.client.post("/api/ask", json=request)
        self.assertEqual(result.json(), {"reply": "Verified"})
        self.assertEqual(json.loads(self.provider.await_args.args[0].content)["input"], [{"role": "user", "content": "Hi"}])
        for reply in ("Ver", "Verified", "Ver", "Verified", ""):
            saved = await self.client.put(url, json={**message, "reply": reply})
            self.assertEqual(saved.status_code, 200)
        turns = (await self.client.get(path)).json()["exchanges"]
        self.assertEqual(turns, [{**message, "id": str(turn), "reply": "Verified"}])
        self.save(chat, "Hi", "Partial")
        turns = (await self.client.get(path)).json()["exchanges"]
        self.assertEqual([t["reply"] for t in turns], ["Verified", "Partial"])

    async def test_mismatched_model_is_rejected_before_provider_access(self):
        chat, turn = uuid4(), uuid4()
        desktop_chats.save_turn(chat, turn, desktop_chats.DesktopTurn(
            question="Hi", reply="", model="gpt-6.2-sol",
        ))
        body = {"chat_id": str(chat), "turn_id": str(turn), "question": "Hi", "model": "gpt-6.2-astra"}
        with patch.object(ask, "read_openai_key") as read_key:
            for accept in ("application/json", ask.STREAM_TYPE):
                result = await self.client.post("/api/ask", json=body, headers={"Accept": accept})
                self.assertEqual(result.status_code, 409)
            read_key.assert_not_called()

    async def test_model_migration_preserves_legacy_chat_and_web_messages(self):
        chat = uuid4()
        turn = self.save(chat, "Old", "Answer")
        with self.db:
            web_id = self.db.execute("INSERT INTO conversations(title) VALUES ('Web')").lastrowid
            self.db.execute(
                "INSERT INTO messages(conversation_id, role, content) VALUES (?, 'user', 'Web question')", (web_id,),
            )
            self.db.execute("ALTER TABLE messages DROP COLUMN desktop_model")
            self.db.execute("PRAGMA user_version = 2")
        session.init_db()
        session.init_db()
        self.assertEqual(desktop_chats.open_chat(chat)["exchanges"], [
            {"id": str(turn), "question": "Old", "reply": "Answer"},
        ])
        web = self.db.execute("SELECT content, desktop_model FROM messages WHERE conversation_id = ?", (web_id,))
        self.assertEqual(tuple(web.fetchone()), ("Web question", None))

    async def test_delete_removes_only_the_selected_chat_and_its_data(self):
        chat, other = uuid4(), uuid4()
        self.save(chat, "First", "Reply")
        self.save(chat, "Unanswered")
        self.save(other, "Keep", "Also keep")
        with self.db:
            web_id = self.db.execute("INSERT INTO conversations(title) VALUES ('Web')").lastrowid
            self.db.execute(
                "INSERT INTO messages(conversation_id, role, content) VALUES (?, 'user', 'Web message')",
                (web_id,),
            )
            self.db.executemany(
                "INSERT INTO desktop_chat_summaries VALUES (?, ?, 'Summary')",
                [(str(chat), "a"), (str(chat), "b"), (str(other), "a")],
            )
        path = f"/api/desktop/chats/{chat}"
        for _ in range(2):
            result = await self.client.delete(path)
            self.assertEqual(result.json(), {"deleted": True})
        self.assertEqual((await self.client.get(path)).status_code, 404)
        self.assertEqual(desktop_chats.list_chats()["chats"], [{"id": str(other), "title": "Keep"}])
        self.assertEqual([row[0] for row in self.db.execute("SELECT content FROM messages ORDER BY id")],
                         ["Keep", "Also keep", "Web message"])
        self.assertEqual([row[0] for row in self.db.execute("SELECT chat_id FROM desktop_chat_summaries")],
                         [str(other)])
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM conversations").fetchone()[0], 2)

    async def test_late_saves_cannot_restore_a_deleted_chat(self):
        chat = uuid4()
        turn = self.save(chat, "Question", "Part")
        path = f"/api/desktop/chats/{chat}"
        await self.client.delete(path)
        session.init_db()
        for turn_id in (turn, uuid4()):
            for reply in ("", "Part", "Part two"):
                result = await self.client.put(f"{path}/turns/{turn_id}", json={
                    "question": "Question", "reply": reply,
                })
                self.assertEqual(result.status_code, 410)
        self.assertEqual((await self.client.get(path)).status_code, 404)
        self.assertEqual(desktop_chats.list_chats()["chats"], [])
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM messages").fetchone()[0], 0)
        fresh = uuid4()
        self.save(fresh, "Question", "Answer")
        self.assertEqual(desktop_chats.list_chats()["chats"], [{"id": str(fresh), "title": "Question"}])

    async def test_summary_finishing_after_delete_cannot_recreate_chat_data(self):
        chat = uuid4()
        self.save(chat, "Old", "A" * 65000)
        self.save(chat, "Recent", "Reply")
        turn = self.save(chat, "Question")
        body = ask.AskRequest(chat_id=chat, turn_id=turn, question="Question")
        history = ask.active_history(body, body.question)
        updates = chat_service.chat_context_updates(chat, history, body.question, None, "test-key")
        self.assertEqual(await anext(updates), "compacting")
        await self.client.delete(f"/api/desktop/chats/{chat}")
        with patch.object(openai_client, "request_text", return_value="Late summary"):
            async for _ in updates:
                pass
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM desktop_chat_summaries").fetchone()[0], 0)

    async def test_request_reads_only_prior_messages_in_this_chat(self):
        chat = uuid4()
        expected = []
        for index in range(8):
            question, reply = f"question {index}", f"answer {index}"
            self.save(chat, question, reply)
            expected.extend([{"role": "user", "content": question}, {"role": "assistant", "content": reply}])
        self.save(uuid4(), "Another chat", "Another answer")
        self.save(chat, "Unanswered detail")
        turn = self.save(chat, "Follow-up")
        self.save(chat, "Later question", "Later answer")
        expected.extend([{"role": "user", "content": "Unanswered detail"}, {"role": "user", "content": "Follow-up"}])

        result = await self.client.post("/api/ask", json={
            "question": "Follow-up", "chat_id": str(chat), "turn_id": str(turn),
        })
        self.assertEqual(result.json(), {"reply": "Verified"})
        self.provider.assert_awaited_once()
        self.assertEqual(json.loads(self.provider.await_args.args[0].content)["input"], expected)

    async def test_retry_reuses_summary_and_preserves_saved_messages(self):
        chat = uuid4()
        for index in range(12):
            self.save(chat, f"Exchange {index}", "Long reply " * 650)
        turn = self.save(chat, "Follow-up")
        body = {"question": "Follow-up", "chat_id": str(chat), "turn_id": str(turn)}
        transcript = desktop_chats.open_chat(chat)
        first = await self.client.post("/api/ask", json=body)
        self.assertEqual(first.json(), {"reply": "Verified"})
        self.assertGreater(self.provider.await_count, 1)
        original_payload = json.loads(self.provider.await_args.args[0].content)
        self.provider.reset_mock()
        second = await self.client.post("/api/ask", json=body)
        self.assertEqual(second.json(), {"reply": "Verified"})
        self.provider.assert_awaited_once()
        self.assertEqual(json.loads(self.provider.await_args.args[0].content), original_payload)
        self.assertEqual(desktop_chats.open_chat(chat), transcript)

        completed = {"type": "response.completed", "response": self.provider.return_value.json()}
        self.provider.reset_mock()
        self.provider.return_value = httpx.Response(200, text=f"data: {json.dumps(completed)}\n\n")
        streamed = await self.client.post("/api/ask", json=body, headers={"Accept": ask.STREAM_TYPE})
        self.assertEqual([json.loads(line) for line in streamed.text.splitlines()], [
            {"delta": "Verified"}, {"done": True, "reply": "Verified"},
        ])
        self.provider.assert_awaited_once()
        self.assertEqual(json.loads(self.provider.await_args.args[0].content), {**original_payload, "stream": True})

    async def test_stream_shows_compaction_while_summary_is_pending(self):
        chat = uuid4()
        release_summary = asyncio.Event()

        async def summarize(*args, **kwargs):
            await release_summary.wait()
            return "Earlier exchanges covered team composition."

        async def answer(*args, **kwargs):
            yield {"status": "searching"}
            yield {"done": True, "reply": "Answer"}

        self.enterContext(patch.object(openai_client, "stream_reply", answer))
        summary = self.enterContext(patch.object(openai_client, "request_text", side_effect=summarize))
        request = Request({"type": "http", "headers": [(b"accept", ask.STREAM_TYPE.encode())]})

        async def stream(turn):
            body = ask.AskRequest(question="Follow-up", chat_id=chat, turn_id=turn)
            response = await ask.ask_redstein(body, request)
            return response.body_iterator

        answer_events = [{"status": "searching"}, {"done": True, "reply": "Answer"}]
        first_turn = self.save(chat, "Follow-up")
        self.assertEqual([json.loads(row) async for row in await stream(first_turn)], answer_events)
        summary.assert_not_awaited()

        for index in range(12):
            self.save(chat, f"Exchange {index}", "Long reply " * 650)
        follow_up = self.save(chat, "Follow-up")
        async with asyncio.timeout(5):
            stopped = await stream(follow_up)
            self.assertEqual(json.loads(await anext(stopped)), {"status": "compacting"})
        await stopped.aclose()
        summary.assert_not_awaited()

        try:
            async with asyncio.timeout(5):
                events = await stream(follow_up)
                self.assertEqual(json.loads(await anext(events)), {"status": "compacting"})
        finally:
            release_summary.set()
        self.assertEqual([json.loads(row) async for row in events], [{"status": "thinking"}, *answer_events])
        self.assertGreater(summary.await_count, 0)

        summary.reset_mock()
        self.assertEqual([json.loads(row) async for row in await stream(follow_up)], answer_events)
        summary.assert_not_awaited()
