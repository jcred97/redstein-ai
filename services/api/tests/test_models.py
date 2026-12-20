import json
import unittest
from unittest.mock import patch

import httpx
from fastapi import FastAPI

from app.ai import openai_client
from app.api import ask, providers

UNSUPPORTED_IDS = [
    "gpt-4o", "gpt-4o-mini", "gpt-4.1", "gpt-4.1-mini", "gpt-4.1-mini-2025-04-14",
    "o3", "o3-2025-04-16", "gpt-5", "gpt-5-mini", "gpt-5-nano", "gpt-5-mini-2025-08-07",
    "gpt-5.1", "gpt-5.1-2025-11-13", "gpt-5.4-nano", "gpt-5.4-nano-2026-03-17",
    "gpt-5.4-mini", "gpt-5.4-mini-2026-03-17", "gpt-5.6-luna", "gpt-5.99-sol",
    "gpt-6-realtime", "gpt-6-image", "gpt-06", "text-embedding-3-small", "gpt-image-1",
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
            *UNSUPPORTED_IDS, "gpt-6-luna", "gpt-6-luna", "gpt-6.2-sol", "gpt-6",
            "gpt-6.10-astra", "gpt-7", "gpt-10.1-mini-2030-01-01",
        ]
        response = httpx.Response(200, json={"data": [{"id": model} for model in ids]})
        with patch.object(httpx.AsyncClient, "get", return_value=response) as get:
            result = await self.client.request("GET", "/api/providers/openai/models")
        get.assert_awaited_once_with(
            "https://api.openai.com/v1/models", headers={"Authorization": "Bearer test-key"}
        )
        self.assertEqual(result.json(), {
            "models": [
                "gpt-10.1-mini-2030-01-01", "gpt-7", "gpt-6.10-astra", "gpt-6.2-sol", "gpt-6-luna", "gpt-6",
            ],
            "default_model": "gpt-6-luna",
            "speed_tiers": {
                "gpt-10.1-mini-2030-01-01": [], "gpt-7": [], "gpt-6": [], "gpt-6.10-astra": [],
                "gpt-6.2-sol": ["fast", "ultrafast"], "gpt-6-luna": ["fast"],
            },
            "reasoning_efforts": {
                "gpt-10.1-mini-2030-01-01": [], "gpt-7": [], "gpt-6": [],
                "gpt-6.10-astra": ["low", "medium", "high", "xhigh", "max"],
                "gpt-6.2-sol": ["low", "medium", "high", "xhigh", "max"],
                "gpt-6-luna": ["none", "low", "medium", "high", "xhigh", "max"],
            },
        })

    async def test_model_list_applies_efforts_only_to_known_gpt_6_families(self):
        levels = ["low", "medium", "high", "xhigh", "max"]
        with_none = ["none", *levels]
        expected = {
            "gpt-6-astra": levels,
            "gpt-6.3-astra": levels,
            "gpt-6.3-astra-2026-12-01": levels,
            "gpt-6-sol": with_none,
            "gpt-6-sol-2026-09-01": with_none,
            "gpt-6.10-sol": levels,
            "gpt-6.3-luna": with_none,
            "gpt-6-terra": with_none,
            "gpt-6.10-terra": with_none,
            "gpt-6.3-mini": [],
            "gpt-6.3-nano": [],
            "gpt-7-astra": [],
            "gpt-7.1-luna-2030-01-01": [],
        }
        response = httpx.Response(200, json={"data": [{"id": model} for model in expected]})
        with patch.object(httpx.AsyncClient, "get", return_value=response):
            result = await self.client.request("GET", "/api/providers/openai/models")
        self.assertEqual(result.json()["reasoning_efforts"], expected)

    async def test_empty_list_is_distinct_from_provider_errors(self):
        for status, data, expected in [(200, {"data": []}, 200), (200, {}, 502), (403, {}, 400)]:
            with patch.object(httpx.AsyncClient, "get", return_value=httpx.Response(status, json=data)):
                result = await self.client.request("GET", "/api/providers/openai/models")
            self.assertEqual(result.status_code, expected)
            self.assertNotIn("test-key", result.text)
            if expected == 200:
                self.assertEqual(result.json()["models"], [])

    async def test_ask_defaults_and_rejects_unsupported_models(self):
        with patch.object(openai_client, "request_text", return_value="OK") as answer:
            for options, model in [({}, "gpt-6-luna"), ({"model": "gpt-10.1-mini"}, "gpt-10.1-mini")]:
                result = await self.client.post("/api/ask", json={"question": "Hi", **options})
                self.assertEqual(result.json(), {"reply": "OK"})
                self.assertEqual(answer.await_args.args[-1]["model"], model)
                self.assertEqual(answer.await_args.args[-1]["service_tier"], "default")
                self.assertNotIn("reasoning", answer.await_args.args[-1])
            for model in UNSUPPORTED_IDS:
                with self.subTest(model=model):
                    result = await self.client.post("/api/ask", json={"question": "Hi", "model": model})
                    self.assertEqual(result.status_code, 400)
            self.assertEqual(answer.await_count, 2)

    async def test_speed_requires_explicit_model_support(self):
        with patch.object(openai_client, "request_text", return_value="OK") as answer:
            body = {"question": "Hi", "model": "gpt-6-luna", "speed": "fast"}
            self.assertEqual((await self.client.post("/api/ask", json=body)).status_code, 200)
            self.assertEqual(answer.await_args.args[-1]["service_tier"], "fast")
            for model, speed in [
                ("gpt-6-luna", "ultrafast"), ("gpt-6.3-astra", "ultrafast"),
                ("gpt-6.2-sol", "auto"), ("gpt-7-sol", "fast"),
            ]:
                result = await self.client.post("/api/ask", json={**body, "model": model, "speed": speed})
                self.assertEqual(result.status_code, 400)
            answer.assert_awaited_once()

    async def test_provider_rejects_supported_ultrafast_without_fallback(self):
        error = {"param": "service_tier", "message": "private details"}
        response = httpx.Response(400, json={"error": error})
        body = {"question": "Hi", "model": "gpt-6.2-sol", "speed": "ultrafast", "reasoning_effort": "high"}
        with patch.object(httpx.AsyncClient, "post", return_value=response) as post:
            result = await self.client.request("POST", "/api/ask", json=body)
        post.assert_awaited_once()
        payload = post.await_args.kwargs["json"]
        self.assertEqual(payload["service_tier"], "ultrafast")
        self.assertEqual(payload["reasoning"], {"effort": "high"})
        self.assertEqual(result.status_code, 400)
        self.assertIn("rejected this speed", result.json()["detail"])
        self.assertNotIn("private details", result.text)

    async def test_reasoning_is_validated_per_model_including_snapshots(self):
        with patch.object(openai_client, "request_text", return_value="OK") as answer:
            valid = [
                ("gpt-6-luna", "none"), ("gpt-6-sol", "none"), ("gpt-6.1-terra-2026-10-01", "none"),
                ("gpt-6.3-astra", "high"), ("gpt-6.3-astra-2026-12-01", "max"),
                ("gpt-6.10-sol", "low"), ("gpt-6.3-luna", "none"), ("gpt-6.10-terra", "none"),
            ]
            for model, effort in valid:
                body = {"question": "Hi", "model": model, "reasoning_effort": effort}
                result = await self.client.post("/api/ask", json=body)
                self.assertEqual(result.json(), {"reply": "OK"})
                payload = answer.await_args.args[-1]
                self.assertEqual(payload["model"], model)
                self.assertEqual(payload["reasoning"], {"effort": effort})
            for model, effort in [
                ("gpt-6-astra", "none"), ("gpt-6.1-sol-2026-10-01", "none"),
                ("gpt-6.3-astra-2026-12-01", "none"), ("gpt-6.10-sol", "none"),
                ("gpt-6.3-mini", "high"), ("gpt-7-astra", "medium"),
                ("gpt-6-luna", "invalid"), ("gpt-7", "medium"),
            ]:
                body = {"question": "Hi", "model": model, "reasoning_effort": effort}
                result = await self.client.post("/api/ask", json=body)
                self.assertEqual(result.status_code, 400)
            self.assertEqual(answer.await_count, len(valid))

    async def test_provider_rejects_inherited_effort_without_retrying(self):
        error = {"param": "reasoning.effort", "code": "unsupported_value", "message": "private details"}
        payload = openai_client.openai_payload("Hi", [], "gpt-6.10-astra", "max")
        for response in [
            httpx.Response(400, json={"error": error}),
            httpx.Response(200, json={"status": "failed", "error": error}),
        ]:
            async with httpx.AsyncClient() as client:
                with patch.object(client, "post", return_value=response) as post:
                    with self.assertRaisesRegex(openai_client.OpenAIError, "intelligence level") as caught:
                        await openai_client.request_text(client, "test-key", payload)
                    self.assertEqual(caught.exception.status, 400)
                    self.assertNotIn("private details", str(caught.exception))
                    post.assert_awaited_once()

        unrelated = httpx.Response(400, json={"error": {"param": "input", "code": "unsupported_value"}})
        with self.assertRaises(openai_client.OpenAIError) as caught:
            await openai_client.check_response(unrelated)
        self.assertEqual(caught.exception.status, 502)

    async def test_stream_reports_rejected_effort_after_partial_text(self):
        chunks = [
            {"type": "response.output_text.delta", "delta": "First"},
            {"type": "response.failed", "response": {"error": {"param": "reasoning.effort"}}},
        ]
        stream = "".join(f"data: {json.dumps(chunk)}\n\n" for chunk in chunks)
        transport = httpx.MockTransport(lambda request: httpx.Response(200, text=stream))
        async with httpx.AsyncClient(transport=transport) as client:
            events = openai_client.stream_reply(client, "test-key", {"reasoning": {"effort": "max"}})
            self.assertEqual(await anext(events), {"delta": "First"})
            with self.assertRaisesRegex(openai_client.OpenAIError, "intelligence level"):
                await anext(events)

    async def test_stream_uses_selected_model_with_search(self):
        async def answer(client, key, payload):
            self.assertEqual(payload["model"], "gpt-6.2-sol")
            self.assertEqual(payload["reasoning"], {"effort": "xhigh"})
            self.assertEqual(payload["service_tier"], "ultrafast")
            self.assertEqual(payload["tools"], [{"type": "web_search"}])
            yield {"done": True, "reply": "OK"}

        with patch.object(openai_client, "stream_reply", answer):
            result = await self.client.post(
                "/api/ask", headers={"Accept": ask.STREAM_TYPE},
                json={"question": "Hi", "model": "gpt-6.2-sol", "reasoning_effort": "xhigh", "speed": "ultrafast"},
            )
        self.assertEqual(result.json(), {"done": True, "reply": "OK"})
