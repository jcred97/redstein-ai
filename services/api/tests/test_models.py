import unittest
from unittest.mock import patch

import httpx
from fastapi import FastAPI

from app.api import ask, providers

DEPRECATED_IDS = [
    "gpt-4o", "gpt-4o-mini", "gpt-4.1", "gpt-4.1-mini", "gpt-4.1-mini-2025-04-14",
    "o3", "o3-2025-04-16", "gpt-5", "gpt-5-mini", "gpt-5-nano", "gpt-5-mini-2025-08-07",
    "gpt-5.1", "gpt-5.1-2025-11-13", "gpt-5.4-nano", "gpt-5.4-nano-2026-03-17",
]


class ModelSelectionTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        app = FastAPI()
        app.include_router(providers.router)
        app.include_router(ask.router)
        self.client = await self.enterAsyncContext(
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")
        )
        for module in (ask, providers):
            self.enterContext(patch.object(module, "read_openai_key", return_value="test-key"))

    async def test_list_filters_and_deduplicates_models_for_saved_key(self):
        ids = [
            *DEPRECATED_IDS, "gpt-6-luna", "gpt-6-luna", "gpt-6.2-sol", "gpt-5.4-mini-2026-03-17",
            "text-embedding-3-small", "gpt-image-1", "gpt-4o-realtime-preview", "gpt-4.1-nano",
        ]
        response = httpx.Response(200, json={"data": [{"id": model} for model in ids]})
        with patch.object(httpx.AsyncClient, "get", return_value=response) as get:
            result = await self.client.request("GET", "/api/providers/openai/models")
        get.assert_awaited_once_with(
            "https://api.openai.com/v1/models", headers={"Authorization": "Bearer test-key"}
        )
        self.assertEqual(result.json(), {
            "models": ["gpt-6.2-sol", "gpt-6-luna", "gpt-5.4-mini-2026-03-17"],
            "default_model": "gpt-6-luna",
        })

    async def test_empty_list_is_distinct_from_provider_errors(self):
        for status, data, expected in [(200, {"data": []}, 200), (200, {}, 502), (403, {}, 400)]:
            with patch.object(httpx.AsyncClient, "get", return_value=httpx.Response(status, json=data)):
                result = await self.client.request("GET", "/api/providers/openai/models")
            self.assertEqual(result.status_code, expected)
            self.assertNotIn("test-key", result.text)
            if expected == 200:
                self.assertEqual(result.json()["models"], [])

    async def test_ask_defaults_and_rejects_unsupported_models(self):
        with patch.object(ask, "request_text", return_value="OK") as answer:
            for options, model in [({}, "gpt-6-luna"), ({"model": "gpt-5.4-mini"}, "gpt-5.4-mini")]:
                result = await self.client.post("/api/ask", json={"question": "Hi", **options})
                self.assertEqual(result.json(), {"reply": "OK"})
                self.assertEqual(answer.await_args.args[-1]["model"], model)
            for model in [*DEPRECATED_IDS, "gpt-image-1"]:
                with self.subTest(model=model):
                    result = await self.client.post("/api/ask", json={"question": "Hi", "model": model})
                    self.assertEqual(result.status_code, 400)
            self.assertEqual(answer.await_count, 2)

    async def test_stream_uses_selected_model_with_search(self):
        async def answer(key, payload):
            self.assertEqual(payload["model"], "gpt-6.2-sol")
            self.assertEqual(payload["tools"], [{"type": "web_search"}])
            yield ask.stream_record(done=True, reply="OK")

        with patch.object(ask, "stream_reply", answer):
            result = await self.client.post(
                "/api/ask", headers={"Accept": ask.STREAM_TYPE}, json={"question": "Hi", "model": "gpt-6.2-sol"}
            )
        self.assertEqual(result.json(), {"done": True, "reply": "OK"})
