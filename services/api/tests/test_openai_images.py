import asyncio
import json
import unittest
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import desktop_images
from test_openai_image_storage import image_png


class OpenAIImageTests(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(desktop_images.router)
        self.client = self.enterContext(TestClient(app, base_url="http://127.0.0.1"))
        self.url = f"/api/desktop/chats/{uuid4()}/generate-image"
        self.body = {"prompt": "An ink drawing of a fox", "model": "gpt-6-luna"}
        self.key = self.enterContext(patch.object(desktop_images, "read_openai_key", return_value="synthetic-key"))
        self.route = self.enterContext(patch.object(desktop_images.chats, "chat_route",
                                                   return_value={"exists": False, "localOnly": False}))
        self.load = self.enterContext(patch.object(desktop_images.chats, "load_chat"))
        self.turn = {"connection": "openai-api", "id": str(uuid4()), "reply": "Private history"}
        self.chat = {"provider": "openai", "mode": "chat", "connection": "openai-api",
                     "localOnly": False, "exchanges": [self.turn]}
        self.requests = []
        self.image = image_png()
        self.response = httpx.Response(200, json={"data": [{"b64_json": self.image, "revised_prompt": "private"}]})

        def upstream(request):
            self.requests.append(request)
            return self.response

        client_type = httpx.AsyncClient
        self.enterContext(patch.object(httpx, "AsyncClient", side_effect=lambda **options:
                                       client_type(transport=httpx.MockTransport(upstream), **options)))

    def test_new_image_uses_api_key_and_only_the_current_prompt(self):
        result = self.client.post(self.url, json=self.body)
        result.raise_for_status()
        self.assertEqual(result.headers["cache-control"], "no-store")
        self.assertEqual(result.json(), {"image": self.image, "reply": "Created an image with OpenAI."})
        request, = self.requests
        self.assertEqual(str(request.url), "https://api.openai.com/v1/images/generations")
        self.assertEqual(request.headers["authorization"], "Bearer synthetic-key")
        self.assertEqual(json.loads(request.content), {
            "prompt": self.body["prompt"], "model": "gpt-image-2.5-flare", "n": 1,
            "quality": "medium", "size": "1024x1024", "output_format": "png",
        })

    def test_existing_api_chat_requires_a_completed_latest_turn_and_no_linked_account(self):
        self.route.return_value["exists"] = True
        body = {**self.body, "previousTurnId": self.turn["id"]}
        for changes in ({"localOnly": True}, {"connection": "chatgpt"}, {"mode": "codex"},
                        {"accountKey": str(uuid4())}, {"exchanges": [{**self.turn, "reply": ""}]},
                        {"exchanges": [{**self.turn, "id": str(uuid4())}]}, {"exchanges": []}):
            self.load.return_value = {**self.chat, **changes}
            self.assertEqual(self.client.post(self.url, json=body).status_code, 409)
        self.key.assert_not_called()
        self.load.return_value = self.chat
        self.client.post(self.url, json=body).raise_for_status()
        request, = self.requests
        self.assertNotIn("Private history", request.content.decode())

    def test_blocks_local_deleted_wrong_workspace_or_untrusted_requests_before_key_lookup(self):
        for route in ({"exists": False, "localOnly": True}, {"exists": True, "localOnly": False},
                      {"exists": False, "localOnly": False, "provider": "llama.cpp"}):
            self.route.return_value = route
            self.assertEqual(self.client.post(self.url, json=self.body).status_code, 409)
        self.route.side_effect = desktop_images.chats.ChatNotFound()
        self.assertEqual(self.client.post(self.url, json=self.body).status_code, 409)
        self.assertEqual(self.client.post(self.url + "?workspace=coding", json=self.body).status_code, 404)
        self.assertEqual(self.client.post(self.url, json=self.body, headers={"Origin": "https://example.org"}).status_code, 403)
        for changes in ({"prompt": " "}, {"model": "local"}, {"accountKey": str(uuid4())}, {"files": ["x"]}):
            self.assertIn(self.client.post(self.url, json={**self.body, **changes}).status_code, (400, 422))
        self.key.assert_not_called()
        self.assertFalse(self.requests)

    def test_provider_failures_and_invalid_images_are_sanitized_and_not_retried(self):
        for status, payload, expected in (
            (403, {"error": "private"}, 403), (429, {"error": "private"}, 429),
            (302, {}, 502), (200, {"data": [{"url": "private"}]}, 502),
            (200, {"data": [{"b64_json": "private"}]}, 502),
            (200, {"data": [{"b64_json": image_png(side=512)}]}, 502),
        ):
            self.requests.clear()
            self.response = httpx.Response(status, json=payload)
            result = self.client.post(self.url, json=self.body)
            self.assertEqual(result.status_code, expected)
            self.assertNotIn("private", result.text)
            self.assertEqual(len(self.requests), 1)

    def test_discard_result_if_chat_becomes_local_only_during_generation(self):
        self.route.side_effect = [{"exists": False, "localOnly": False}, {"exists": False, "localOnly": True}]
        result = self.client.post(self.url, json=self.body)
        self.assertEqual(result.status_code, 409)
        self.assertNotIn(self.image, result.text)
        self.assertEqual(len(self.requests), 1)

    def test_discard_result_after_key_change(self):
        self.key.side_effect = ["synthetic-key", "replacement"]
        result = self.client.post(self.url, json=self.body)
        self.assertEqual(result.status_code, 409)
        self.assertNotIn(self.image, result.text)
        self.assertEqual(len(self.requests), 1)

    def test_disconnect_cancels_pending_generation(self):
        cancelled = []

        async def pending(key, prompt):
            try:
                await asyncio.sleep(60)
            finally:
                cancelled.append(True)

        with patch.object(desktop_images, "wait_for_disconnect", return_value=None), \
                patch.object(desktop_images, "generate_image", pending):
            result = self.client.post(self.url, json=self.body)
        self.assertEqual(result.status_code, 499)
        self.assertEqual(cancelled, [True])
