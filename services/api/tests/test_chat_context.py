import asyncio
import json
import sqlite3
import unittest
from contextlib import closing
from unittest.mock import AsyncMock, patch
from uuid import UUID, uuid4

import httpx
from fastapi import FastAPI, HTTPException
from starlette.requests import Request

from app.ai import chat_context, openai_client
from app.api import ask, desktop_chats
from app.db import conversation_repository, session
from app.services import chat_service
from migration_fixture import remove_desktop_routing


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
            updates = [item async for item in chat_context.prepare_history(
                chat_context.plan_history(history, "What should I pick?"), summary, model=openai_client.OPENAI_MODEL,
            )]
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

    async def test_summary_must_fit_space_left_by_latest_exchange_and_question(self):
        history = [
            {"role": "user", "content": "Old"},
            {"role": "assistant", "content": "A" * 2_000},
            {"role": "user", "content": "Recent"},
            {"role": "assistant", "content": "B" * 63_000},
        ]
        question = "Follow-up"
        plan = chat_context.plan_history(history, question)
        self.assertEqual(plan.recent, history[-2:])
        summary = AsyncMock(return_value="S" * plan.summary_limit)
        updates = chat_context.prepare_history(plan, summary, model=openai_client.OPENAI_MODEL)
        result = [item async for item in updates][-1]
        size = sum(len(message["content"]) + 16 for message in result)
        self.assertEqual(size + len(question) + 16, 64_000)

        too_long = "S" * (plan.summary_limit + 1)
        for cached in (False, True):
            with self.subTest(cached=cached):
                updates = chat_context.prepare_history(
                    plan, AsyncMock(return_value=too_long), model=openai_client.OPENAI_MODEL,
                    cached_summary=(lambda payload: too_long) if cached else None,
                )
                with self.assertRaisesRegex(ValueError, "summary"):
                    async for _ in updates:
                        pass

    async def test_empty_history_starts_fresh_without_summarizing(self):
        summarize = AsyncMock()
        plan = chat_context.plan_history([], "Hello")
        updates = chat_context.prepare_history(plan, summarize, model=openai_client.OPENAI_MODEL)
        self.assertEqual([item async for item in updates], [[]])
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

    def save_legacy_question(self, chat_id, question):
        turn_id = uuid4()
        with self.db:
            self.db.execute(
                """INSERT OR IGNORE INTO conversations(desktop_id, title, desktop_provider, desktop_connection,
                                                      desktop_mode, desktop_workspace)
                   VALUES (?, 'Legacy chat', 'openai', 'openai-api', 'chat', 'chat')""", (str(chat_id),)
            )
            self.db.execute(
                """INSERT INTO messages(conversation_id, desktop_turn_id, role, content)
                   SELECT id, ?, 'user', ? FROM conversations WHERE desktop_id = ?""",
                (str(turn_id), question, str(chat_id)),
            )
        return turn_id

    async def test_chat_management_preserves_history_and_activity_time(self):
        chat = uuid4()
        self.save(chat, "Question", "Reply")
        history = conversation_repository.open_chat(chat)
        original, = conversation_repository.list_chats()
        path = f"/api/desktop/chats/{chat}"
        result = await self.client.patch(path, json={"title": "  My plans  ", "pinned": True})
        expected = {**original, "title": "My plans", "pinned": True}
        self.assertEqual(result.json(), expected)
        archived = await self.client.patch(path, json={"archived": True})
        self.assertEqual(archived.json(), {**expected, "archived": True})
        session.init_db()
        self.assertEqual((await self.client.get("/api/desktop/chats")).json()["chats"], [archived.json()])
        restored = await self.client.patch(path, json={"archived": False})
        self.assertEqual(restored.json(), expected)
        unpinned = await self.client.patch(path, json={"pinned": False})
        self.assertEqual(unpinned.json(), {**expected, "pinned": False})
        self.assertEqual(conversation_repository.open_chat(chat), history)

    async def test_chat_changes_reject_malformed_input_and_unknown_ids(self):
        chat = uuid4()
        self.save(chat, "Question")
        path = f"/api/desktop/chats/{chat}"
        before = conversation_repository.list_chats()
        for body in [{}, {"title": "  "}, {"title": "x" * 101}, {"title": None}, {"pinned": 1},
                     {"archived": "true"}, {"archived": None}, {"title": "Changed", "unknown": True}]:
            response = await self.client.patch(path, json=body)
            self.assertIn(response.status_code, (400, 422), body)
        self.assertEqual(conversation_repository.list_chats(), before)
        await self.client.delete(path)
        self.assertEqual((await self.client.patch(path, json={"pinned": True})).status_code, 404)

    async def test_manual_rename_wins_during_and_after_title_generation(self):
        chat = uuid4()
        turn = self.save(chat, "Question", "Reply")

        def delayed_title(*args):
            conversation_repository.update_chat(chat, title="Chosen")
            return "Generated"

        path = f"/api/desktop/chats/{chat}/title"
        with patch.object(desktop_chats, "read_openai_key", return_value="test-key"), \
                patch.object(desktop_chats, "generate_chat_title", side_effect=delayed_title) as generate:
            for _ in range(2):
                result = await self.client.post(path, json={"turn_id": str(turn)})
                self.assertEqual(result.json(), {"title": "Chosen"})
            generate.assert_called_once()

    async def test_branch_copies_only_earlier_context_and_keeps_original(self):
        chat = uuid4()
        first = uuid4()
        conversation_repository.save_turn(chat, first, "Plan?", "Travel", "gpt-6-luna")
        selected = self.save(chat, "Old question", "Old answer")
        self.save(chat, "Later", "Later answer")
        with self.db:
            self.db.execute("UPDATE messages SET created_at = '2024-01-02 03:04:05' WHERE desktop_turn_id = ?", (str(first),))
        original = conversation_repository.open_chat(chat)
        self.assertEqual(original[0]["replyAt"], "2024-01-02T03:04:05Z")
        conversation_repository.save_summary(chat, "hash", "Original summary")
        path = f"/api/desktop/chats/{chat}/turns/{selected}/branch"
        response = await self.client.post(path, json={"question": " New question ", "model": "gpt-6.2-sol"})
        self.assertEqual(response.status_code, 200)
        branch = response.json()
        branch_id = UUID(branch["id"])
        new_turn = UUID(branch["exchanges"][-1]["id"])
        self.assertNotEqual(branch_id, chat)
        workspaces = self.db.execute(
            "SELECT desktop_workspace FROM conversations WHERE desktop_id IN (?, ?)",
            (str(chat), str(branch_id)),
        )
        self.assertEqual([row[0] for row in workspaces], ["chat", "chat"])
        self.assertNotEqual(new_turn, selected)
        self.assertEqual(branch["title"], "Branch · New question")
        self.assertEqual(branch["updatedAt"], conversation_repository.list_chats()[0]["updatedAt"])
        self.assertEqual(branch["exchanges"], [
            original[0],
            {"id": str(new_turn), "question": "New question", "model": "gpt-6.2-sol", "reply": "", "connection": "openai-api",
             "questionAt": branch["exchanges"][-1]["questionAt"]},
        ])
        self.assertEqual(conversation_repository.open_chat(branch_id), branch["exchanges"])
        self.assertIsNone(conversation_repository.get_summary(branch_id, "hash"))
        self.assertEqual(conversation_repository.active_history(branch_id, new_turn, "New question", "gpt-6.2-sol"), [
            {"role": "user", "content": "Plan?"}, {"role": "assistant", "content": "Travel"},
        ])
        result = conversation_repository.save_turn(branch_id, new_turn, "New question", "New answer", "gpt-6.2-sol")
        self.assertFalse(result["needs_title"])
        self.assertEqual(conversation_repository.open_chat(chat), original)
        self.assertEqual(conversation_repository.get_summary(chat, "hash"), "Original summary")

    async def test_branch_rejects_invalid_input_and_foreign_turns_without_creating_chats(self):
        chat, other = uuid4(), uuid4()
        turn = self.save(chat, "Question", "Reply")
        self.save(other, "Other")
        before = conversation_repository.list_chats()
        body = {"question": "Question", "model": "gpt-6-luna"}
        path = f"/api/desktop/chats/{chat}/turns/{turn}/branch"
        for payload in [{**body, "question": " "}, {**body, "model": "invalid"}]:
            self.assertEqual((await self.client.post(path, json=payload)).status_code, 400)
        self.assertEqual((await self.client.post(path, json={})).status_code, 422)
        for source, selected in [(other, turn), (uuid4(), turn), (chat, uuid4())]:
            url = f"/api/desktop/chats/{source}/turns/{selected}/branch"
            self.assertEqual((await self.client.post(url, json=body)).status_code, 404)
        self.assertEqual(conversation_repository.list_chats(), before)
        response = await self.client.post(path, json=body)
        self.assertEqual(len(response.json()["exchanges"]), 1)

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

    async def test_staged_question_keeps_its_model_through_completion_and_reopening(self):
        chat, turn = uuid4(), uuid4()
        path = f"/api/desktop/chats/{chat}"
        for update in [
            {"reply": "", "model": "gpt-6.2-sol"},
            {"reply": "Answer", "model": "gpt-6.2-sol"},
            {"reply": "Answer"},
        ]:
            saved = await self.client.put(f"{path}/turns/{turn}", json={"question": "Hi", **update})
            self.assertEqual(saved.status_code, 200)
            opened = await self.client.get(path)
            times = saved.json()
            self.assertTrue(times["questionAt"].endswith("Z"))
            self.assertEqual(times["updatedAt"], conversation_repository.list_chats()[0]["updatedAt"])
            self.assertEqual("replyAt" in times, bool(update["reply"]))
            self.assertEqual(opened.json()["exchanges"], [
                {"id": str(turn), "question": "Hi", "reply": update["reply"], "model": "gpt-6.2-sol", "connection": "openai-api",
                 **{key: times[key] for key in ("questionAt", "replyAt") if key in times}},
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
        for reply in ("Verified", "Verified", ""):
            saved = await self.client.put(url, json={**message, "reply": reply})
            self.assertEqual(saved.status_code, 200)
        turns = (await self.client.get(path)).json()["exchanges"]
        self.assertEqual(turns, [{**message, "id": str(turn), "reply": "Verified", "connection": "openai-api",
                                  "questionAt": saved.json()["questionAt"], "replyAt": saved.json()["replyAt"]}])
        self.save(chat, "Hi", "Second answer")
        turns = (await self.client.get(path)).json()["exchanges"]
        self.assertEqual([t["reply"] for t in turns], ["Verified", "Second answer"])

    async def test_completed_reply_is_immutable_even_for_prefixes_and_extensions(self):
        chat, turn = uuid4(), uuid4()
        url = f"/api/desktop/chats/{chat}/turns/{turn}"
        message = {"question": "Hi", "model": "gpt-6.2-sol", "reply": "Done", "effort": "high"}
        await self.client.put(url, json={**message, "reply": ""})
        for invalid in [{"reply": "  \n"}, {"model": "gpt-6-luna"}]:
            self.assertEqual((await self.client.put(url, json={**message, **invalid})).status_code, 409)
        first = await self.client.put(url, json=message)
        self.assertEqual(first.status_code, 200)
        original = desktop_chats.open_chat(chat)
        for invalid in [{"reply": "Do"}, {"reply": "Done again"}, {"reply": "Other"}, {"effort": "low"}]:
            self.assertEqual((await self.client.put(url, json={**message, **invalid})).status_code, 409)
        self.assertEqual((await self.client.put(url, json=message)).json(), first.json())
        self.assertEqual(desktop_chats.open_chat(chat), original)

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
            self.db.execute("UPDATE messages SET created_at = '2024-06-03 10:20:30' WHERE role = 'user'")
            self.db.execute("UPDATE messages SET created_at = '2024-06-03 10:21:31' WHERE role = 'assistant'")
            web_id = self.db.execute("INSERT INTO conversations(title) VALUES ('Web')").lastrowid
            self.db.execute(
                "INSERT INTO messages(conversation_id, role, content) VALUES (?, 'user', 'Web question')", (web_id,),
            )
            remove_desktop_routing(self.db)
            self.db.execute("ALTER TABLE messages DROP COLUMN desktop_context_checked")
            self.db.execute("ALTER TABLE messages DROP COLUMN desktop_model")
            self.db.execute("ALTER TABLE conversations DROP COLUMN pinned")
            self.db.execute("ALTER TABLE conversations DROP COLUMN archived")
            self.db.execute("ALTER TABLE conversations DROP COLUMN manual_title")
            self.db.execute("ALTER TABLE conversations DROP COLUMN project_id")
            self.db.execute("DROP TABLE desktop_documents")
            self.db.execute("DROP TABLE desktop_project_files")
            self.db.execute("DROP TABLE desktop_projects")
            self.db.execute("PRAGMA user_version = 2")
        session.init_db()
        session.init_db()
        self.assertEqual(desktop_chats.open_chat(chat)["exchanges"], [
            {"id": str(turn), "question": "Old", "reply": "Answer", "connection": "openai-api",
             "questionAt": "2024-06-03T10:20:30Z", "replyAt": "2024-06-03T10:21:31Z"},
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
        remaining, = desktop_chats.list_chats()["chats"]
        self.assertTrue(remaining.pop("updatedAt").endswith("Z"))
        self.assertEqual(remaining, {"id": str(other), "title": "Keep", "pinned": False, "archived": False,
                                     "provider": "openai", "connection": "openai-api", "mode": "chat", "localOnly": False})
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
        remaining, = desktop_chats.list_chats()["chats"]
        self.assertTrue(remaining.pop("updatedAt").endswith("Z"))
        self.assertEqual(remaining, {"id": str(fresh), "title": "Question", "pinned": False, "archived": False,
                                     "provider": "openai", "connection": "openai-api", "mode": "chat", "localOnly": False})

    async def test_summary_finishing_after_delete_cannot_recreate_chat_data(self):
        chat = uuid4()
        self.save(chat, "Old", "A" * 65000)
        self.save(chat, "Recent", "Reply")
        turn = self.save(chat, "Question")
        body = ask.AskRequest(chat_id=chat, turn_id=turn, question="Question")
        history = ask.active_history(body, body.question)
        plan = chat_context.plan_history(history, body.question)
        updates = chat_service.chat_context_updates(chat, plan, None, "test-key", model=body.model)
        self.assertEqual(await anext(updates), "compacting")
        async def delayed_summary(*args):
            await self.client.delete(f"/api/desktop/chats/{chat}")
            return "Late summary"

        with patch.object(openai_client, "request_text", side_effect=delayed_summary) as summary, self.assertRaises(ValueError):
            async for _ in updates:
                pass
        summary.assert_awaited_once()
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM desktop_chat_summaries").fetchone()[0], 0)

    async def test_request_reads_only_prior_completed_exchanges_in_this_chat(self):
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
        expected.append({"role": "user", "content": "Follow-up"})

        result = await self.client.post("/api/ask", json={
            "question": "Follow-up", "chat_id": str(chat), "turn_id": str(turn),
        })
        self.assertEqual(result.json(), {"reply": "Verified"})
        self.provider.assert_awaited_once()
        self.assertEqual(json.loads(self.provider.await_args.args[0].content)["input"], expected)

    async def test_stream_only_returns_validated_statistics_with_the_completed_reply(self):
        chat = uuid4()
        turn = self.save(chat, "Hi")
        body = {"question": "Hi", "chat_id": str(chat), "turn_id": str(turn), "speed": "fast"}
        transcript = desktop_chats.open_chat(chat)
        answer = self.provider.return_value.json()
        for tier, count, expected in [
            ("default", 120, {"outputTokens": 120, "reportedSpeed": "standard"}),
            ("standard", 0, {"outputTokens": 0, "reportedSpeed": "standard"}),
            ("priority", None, {"reportedSpeed": "fast"}),
            ("fast", False, {"reportedSpeed": "fast"}),
            ("ultrafast", -1, {"reportedSpeed": "ultrafast"}),
            ("other", 7, {"outputTokens": 7}),
            (None, "7", {}),
            ([], 2**53, {}),
            (None, 2.5, {}),
        ]:
            with self.subTest(tier=tier, count=count):
                completed = {"type": "response.completed", "response": {
                    **answer, "id": "private", "service_tier": tier,
                    "usage": {"output_tokens": count, "total_tokens": 500, "output_tokens_details": {"reasoning_tokens": 3}},
                }}
                self.provider.return_value = httpx.Response(200, text=f"data: {json.dumps(completed)}\n\n")
                result = await self.client.post("/api/ask", json=body, headers={"Accept": ask.STREAM_TYPE})
                self.assertEqual([json.loads(line) for line in result.text.splitlines()], [
                    {"delta": "Verified"}, {"done": True, "reply": "Verified", **expected},
                ])
        self.assertEqual(desktop_chats.open_chat(chat), transcript)

    async def test_exact_context_limit_reaches_provider_intact_with_or_without_history(self):
        previous = [{"role": "user", "content": "Q"}, {"role": "assistant", "content": "A" * 50_000}]
        for accept in ("application/json", ask.STREAM_TYPE):
            if accept == ask.STREAM_TYPE:
                completed = {"type": "response.completed", "response": self.provider.return_value.json()}
                self.provider.return_value = httpx.Response(200, text=f"data: {json.dumps(completed)}\n\n")
            for history, length in [([], 63_984), (previous, 13_951)]:
                with self.subTest(length=length, accept=accept):
                    chat = uuid4()
                    if history:
                        self.save(chat, history[0]["content"], history[1]["content"])
                    self.save(chat, "Unanswered")
                    question = "X" * length
                    turn = self.save(chat, question)
                    body = {"chat_id": str(chat), "turn_id": str(turn), "question": question}
                    self.provider.reset_mock()
                    result = await self.client.post("/api/ask", json=body, headers={"Accept": accept})
                    self.assertEqual(result.status_code, 200)
                    self.assertEqual(json.loads(result.text.splitlines()[-1])["reply"], "Verified")
                    self.provider.assert_awaited_once()
                    payload = json.loads(self.provider.await_args.args[0].content)
                    self.assertEqual(payload["input"], [*history, {"role": "user", "content": question}])

    async def test_oversized_question_or_latest_exchange_is_rejected_before_provider_access(self):
        for turns, length in [(0, 63_985), (1, 13_952), (1, 20_000), (2, 20_000), (2, 13_951)]:
            chat = uuid4()
            if turns == 2:
                self.save(chat, "Older", "Earlier reply")
            if turns:
                self.save(chat, "Q", "A" * 50_000)
            question = "X" * length
            turn = self.save_legacy_question(chat, question)
            body = {"chat_id": str(chat), "turn_id": str(turn), "question": question}
            transcript = desktop_chats.open_chat(chat)
            for accept in ("application/json", ask.STREAM_TYPE):
                with self.subTest(turns=turns, length=length, accept=accept):
                    self.provider.reset_mock()
                    result = await self.client.post("/api/ask", json=body, headers={"Accept": accept})
                    self.assertEqual(result.status_code, 400)
                    self.assertIn("shorten", result.json()["detail"].lower())
                    self.provider.assert_not_awaited()
                    self.assertEqual(desktop_chats.open_chat(chat), transcript)

    async def test_rejected_follow_up_is_not_saved_or_branched(self):
        chat, turn = uuid4(), uuid4()
        self.save(chat, "Q", "A" * 50_000)
        url = f"/api/desktop/chats/{chat}/turns/{turn}"
        original = desktop_chats.open_chat(chat)
        draft = {"question": "X" * 20_000, "model": "gpt-6.2-sol"}
        saved = await self.client.put(url, json={**draft, "reply": ""})
        self.assertEqual(saved.status_code, 400)
        self.assertEqual(desktop_chats.open_chat(chat), original)

        replacement = {**draft, "question": "Short"}
        retry = await self.client.put(url, json={**replacement, "reply": ""})
        self.assertEqual(retry.status_code, 200)
        before = desktop_chats.open_chat(chat)
        branch = await self.client.post(f"{url}/branch", json=draft)
        self.assertEqual(branch.status_code, 400)
        self.assertEqual(desktop_chats.open_chat(chat), before)
        self.assertEqual(len(conversation_repository.list_chats()), 1)
        self.provider.assert_not_awaited()

        completed = {"type": "response.completed", "response": self.provider.return_value.json()}
        self.provider.return_value = httpx.Response(200, text=f"data: {json.dumps(completed)}\n\n")
        body = {**replacement, "chat_id": str(chat), "turn_id": str(turn)}
        result = await self.client.post("/api/ask", json=body, headers={"Accept": ask.STREAM_TYPE})
        self.assertEqual(json.loads(result.text.splitlines()[-1]), {"done": True, "reply": "Verified"})
        self.provider.assert_awaited_once()
        self.assertEqual(json.loads(self.provider.await_args.args[0].content)["input"], [
            {"role": "user", "content": "Q"},
            {"role": "assistant", "content": "A" * 50_000},
            {"role": "user", "content": "Short"},
        ])

    async def test_rejected_follow_up_stays_out_of_a_shorter_retry(self):
        reply = "A" * 50_000
        for length in (20_000, 63_984):
            with self.subTest(length=length):
                chat = uuid4()
                self.save(chat, "Q", reply)
                rejected = "REJECTED".ljust(length, "X")
                turn = self.save_legacy_question(chat, rejected)
                self.provider.reset_mock()
                result = await self.client.post("/api/ask", json={
                    "chat_id": str(chat), "turn_id": str(turn), "question": rejected,
                })
                self.assertEqual(result.status_code, 400)
                self.provider.assert_not_awaited()

                retry = self.save(chat, "Short")
                result = await self.client.post("/api/ask", json={
                    "chat_id": str(chat), "turn_id": str(retry), "question": "Short",
                })
                self.assertEqual(result.json(), {"reply": "Verified"})
                self.provider.assert_awaited_once()
                self.assertEqual(json.loads(self.provider.await_args.args[0].content)["input"], [
                    {"role": "user", "content": "Q"},
                    {"role": "assistant", "content": reply},
                    {"role": "user", "content": "Short"},
                ])

    async def test_late_completion_is_paired_with_its_own_question_and_excluded_from_prior_requests(self):
        chat = uuid4()
        first = self.save(chat, "First")
        second = self.save(chat, "Second", "Two")
        conversation_repository.save_turn(chat, first, "First", "One", None)
        self.assertEqual(conversation_repository.active_history(chat, second, "Second", openai_client.OPENAI_MODEL), [])
        latest = self.save(chat, "Continue")
        self.assertEqual(conversation_repository.active_history(chat, latest, "Continue", openai_client.OPENAI_MODEL), [
            {"role": "user", "content": "First"}, {"role": "assistant", "content": "One"},
            {"role": "user", "content": "Second"}, {"role": "assistant", "content": "Two"},
        ])

    async def test_unanswered_questions_are_excluded_from_summary_requests(self):
        chat = uuid4()
        self.save(chat, "INTERRUPTED")
        self.save(chat, "Q", "A" * 50_000)
        self.save_legacy_question(chat, "REJECTED".ljust(20_000, "X"))
        self.save(chat, "Recent", "B" * 20_000)
        turn = self.save(chat, "Short")
        transcript = desktop_chats.open_chat(chat)
        result = await self.client.post("/api/ask", json={
            "chat_id": str(chat), "turn_id": str(turn), "question": "Short",
        })
        self.assertEqual(result.json(), {"reply": "Verified"})
        self.assertGreater(self.provider.await_count, 1)
        for call in self.provider.await_args_list:
            self.assertFalse(b"REJECTED" in call.args[0].content, "Rejected text reached the provider")
            self.assertNotIn(b"INTERRUPTED", call.args[0].content)
        self.assertEqual(desktop_chats.open_chat(chat), transcript)

    async def test_branch_copies_only_completed_pairs_and_preserves_unanswered_turns_in_the_source(self):
        chat = uuid4()
        self.save_legacy_question(chat, "Earlier detail")
        self.save(chat, "Q", "A" * 50_000)
        for question in ("X" * 63_984, "Old retry", "Y" * 63_984):
            self.save_legacy_question(chat, question)
        original = desktop_chats.open_chat(chat)
        with self.db:
            remove_desktop_routing(self.db)
            self.db.execute("ALTER TABLE messages DROP COLUMN desktop_context_checked")
            self.db.execute("PRAGMA user_version = 7")
        session.init_db()
        self.assertEqual(desktop_chats.open_chat(chat), original)

        self.save(chat, "New detail")
        selected = self.save(chat, "Replace me", "B" * 65_000)
        source = desktop_chats.open_chat(chat)
        draft = {"question": "Next", "model": "gpt-6.2-sol"}
        branch = await self.client.post(f"/api/desktop/chats/{chat}/turns/{selected}/branch", json=draft)
        self.assertEqual(branch.status_code, 200)
        copy = branch.json()
        self.assertEqual(copy["exchanges"][:-1], [original["exchanges"][1]])
        self.assertEqual(desktop_chats.open_chat(chat), source)
        result = await self.client.post("/api/ask", json={
            **draft, "chat_id": copy["id"], "turn_id": copy["exchanges"][-1]["id"],
        })
        self.assertEqual(result.json(), {"reply": "Verified"})
        self.provider.assert_awaited_once()
        self.assertEqual(json.loads(self.provider.await_args.args[0].content)["input"], [
            {"role": "user", "content": "Q"},
            {"role": "assistant", "content": "A" * 50_000},
            {"role": "user", "content": "Next"},
        ])

    async def test_oversized_draft_does_not_block_a_shorter_retry_or_create_a_branch(self):
        chat, turn = uuid4(), uuid4()
        first = self.save(chat, "First", "Answer")
        url = f"/api/desktop/chats/{chat}/turns"
        original = desktop_chats.open_chat(chat)
        draft = {"question": "X" * 63_985, "model": "gpt-6.2-sol"}
        saved = await self.client.put(f"{url}/{turn}", json={**draft, "reply": ""})
        branch = await self.client.post(f"{url}/{first}/branch", json=draft)
        for response in (saved, branch):
            self.assertEqual(response.status_code, 400)
            self.assertIn("63,984", response.json()["detail"])
        self.assertEqual(desktop_chats.open_chat(chat), original)
        self.assertEqual(len(conversation_repository.list_chats()), 1)

        draft["question"] = "Shorter"
        saved = await self.client.put(f"{url}/{turn}", json={**draft, "reply": ""})
        self.assertEqual(saved.status_code, 200)
        result = await self.client.post("/api/ask", json={**draft, "chat_id": str(chat), "turn_id": str(turn)})
        self.assertEqual(result.json(), {"reply": "Verified"})

    async def test_retry_reuses_summary_and_preserves_saved_messages(self):
        chat = uuid4()
        for index in range(12):
            self.save(chat, f"Exchange {index}", "Long reply " * 650)
        turn = self.save(chat, "Follow-up")
        body = {
            "question": "Follow-up", "chat_id": str(chat), "turn_id": str(turn),
            "model": "gpt-6.2-sol", "reasoning_effort": "high",
        }
        transcript = desktop_chats.open_chat(chat)
        first = await self.client.post("/api/ask", json=body)
        self.assertEqual(first.json(), {"reply": "Verified"})
        self.assertGreater(self.provider.await_count, 1)
        for call in self.provider.await_args_list[:-1]:
            payload = json.loads(call.args[0].content)
            self.assertEqual(payload["model"], "gpt-6.2-sol")
            self.assertEqual(payload["reasoning"], {"effort": "low"})
        original_payload = json.loads(self.provider.await_args.args[0].content)
        self.assertEqual(original_payload["model"], "gpt-6.2-sol")
        self.assertEqual(original_payload["reasoning"], {"effort": "high"})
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

    async def test_switching_models_rebuilds_summaries_with_supported_reasoning(self):
        chat = uuid4()
        self.save(chat, "Old", "A" * 65000)
        self.save(chat, "Recent", "Reply")
        turn = self.save(chat, "Follow-up")
        body = {"question": "Follow-up", "chat_id": str(chat), "turn_id": str(turn)}
        for model in ("gpt-6.2-sol", "gpt-6.2-astra", "gpt-6-mini"):
            with self.subTest(model=model):
                self.provider.reset_mock()
                result = await self.client.post("/api/ask", json={**body, "model": model})
                self.assertEqual(result.json(), {"reply": "Verified"})
                self.assertGreater(self.provider.await_count, 1)
                for call in self.provider.await_args_list[:-1]:
                    payload = json.loads(call.args[0].content)
                    self.assertEqual(payload["model"], model)
                    if model == "gpt-6-mini":
                        self.assertNotIn("reasoning", payload)
                    else:
                        self.assertEqual(payload["reasoning"], {"effort": "low"})

    async def test_failed_summary_stops_stream_without_caching_or_switching_models(self):
        chat = uuid4()
        self.save(chat, "Old", "A" * 65000)
        self.save(chat, "Recent", "Reply")
        turn = self.save(chat, "Follow-up")
        body = {"question": "Follow-up", "chat_id": str(chat), "turn_id": str(turn), "model": "gpt-6.2-sol"}
        self.provider.return_value = httpx.Response(429)
        result = await self.client.post("/api/ask", json=body, headers={"Accept": ask.STREAM_TYPE})
        self.assertEqual([json.loads(line) for line in result.text.splitlines()], [
            {"status": "compacting"},
            {"error": "OpenAI reached a usage limit. Check your billing or try again later."},
        ])
        self.provider.assert_awaited_once()
        self.assertEqual(json.loads(self.provider.await_args.args[0].content)["model"], body["model"])
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM desktop_chat_summaries").fetchone()[0], 0)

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
            body = ask.AskRequest(question="Follow-up", chat_id=chat, turn_id=turn, model="gpt-6.2-sol")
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
        for call in summary.await_args_list:
            self.assertEqual(call.args[2]["model"], "gpt-6.2-sol")

        summary.reset_mock()
        self.assertEqual([json.loads(row) async for row in await stream(follow_up)], answer_events)
        summary.assert_not_awaited()
