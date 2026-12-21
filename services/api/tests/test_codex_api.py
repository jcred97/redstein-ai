import json
import unittest
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import codex_api


class CodexApiTests(unittest.TestCase):
    turns = "/api/desktop/codex-api/turns"
    responses = "/api/desktop/codex-api/v1/responses"
    model = "gpt-6-luna"

    def setUp(self):
        app = FastAPI()
        app.include_router(codex_api.router)
        self.client = self.enterContext(TestClient(app, base_url="http://127.0.0.1"))
        self.turn = {"chatId": str(uuid4()), "projectId": str(uuid4()), "model": self.model}
        self.messages = [{"role": "user", "type": "message", "content": [{"type": "input_text", "text": "Hello"}]}]
        self.route = self.enterContext(patch.object(codex_api.chats, "chat_route",
                                                   return_value={"exists": False, "localOnly": False}))
        self.load = self.enterContext(patch.object(codex_api.chats, "load_chat"))
        self.key = self.enterContext(patch.object(codex_api, "read_openai_key", return_value="synthetic-key"))
        self.models = self.enterContext(patch.object(codex_api, "available_models", return_value={self.model}))
        self.requests = []
        self.reply = httpx.Response(200, headers={"Content-Type": "text/event-stream"}, content=b"data: ok\n\n")

        def upstream(request):
            self.requests.append(request)
            return self.reply

        client_type = httpx.AsyncClient

        def mock_client(**options):
            return client_type(transport=httpx.MockTransport(upstream), **options)

        self.enterContext(patch.object(codex_api.httpx, "AsyncClient", side_effect=mock_client))

    def authorize(self):
        result = self.client.post(self.turns, json=self.turn)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.headers["cache-control"], "no-store")
        self.assertNotIn("synthetic-key", result.text)
        return {"Authorization": "Bearer " + result.json()["token"]}

    def send(self, headers, **changes):
        payload = {"model": self.model, "stream": True, "input": self.messages, **changes}
        return self.client.post(self.responses, headers=headers, json=payload)

    def test_single_use_text_stream_uses_saved_key_only_upstream(self):
        headers = self.authorize()
        result = self.send(headers, store=True, tools=[{"type": "web_search"}], service_tier="fast")
        self.assertEqual(result.content, b"data: ok\n\n")
        self.assertEqual(self.send(headers).status_code, 401)
        self.assertEqual(len(self.requests), 1)
        request = self.requests[0]
        self.assertEqual(str(request.url), codex_api.RESPONSES_URL)
        self.assertEqual(request.headers["authorization"], "Bearer synthetic-key")
        self.assertEqual(json.loads(request.content), {
            "model": self.model, "input": self.messages, "store": False, "stream": True,
            "service_tier": "default",
        })

    def test_only_the_authorized_speed_reaches_the_api(self):
        self.turn["speed"] = "ultrafast"
        self.assertEqual(self.client.post(self.turns, json=self.turn).status_code, 400)
        self.models.assert_not_called()
        self.turn["speed"] = "fast"
        result = self.send(self.authorize(), service_tier="ultrafast")
        self.assertEqual(result.status_code, 200)
        self.assertEqual(json.loads(self.requests[0].content)["service_tier"], "fast")

    def rejected_fast_request(self):
        self.turn.update(speed="fast", effort="high")
        error = {"param": "service_tier", "message": "private details"}
        self.reply = httpx.Response(400, json={"error": error})
        self.headers = self.authorize()
        return self.send(self.headers)

    def test_rejected_fast_request_stays_private_without_fallback(self):
        result = self.rejected_fast_request()
        self.assertEqual(len(self.requests), 1)
        payload = json.loads(self.requests[0].content)
        self.assertEqual(payload["service_tier"], "fast")
        self.assertEqual(payload["reasoning"], {"effort": "high"})
        self.assertIn("event: error", result.text)
        self.assertNotIn("private details", result.text)

    def test_rejected_fast_request_identifies_speed_in_stream_error(self):
        result = self.rejected_fast_request()
        self.assertIn("rejected this speed", result.text)
        self.assertEqual(self.send(self.headers).status_code, 401)
        self.assertEqual(len(self.requests), 1)
        self.assertEqual(self.client.delete(self.turns, headers=self.authorize()).json(), {"cancelled": True})
        cleanup = self.client.delete(self.turns, headers=self.headers)
        self.assertEqual(cleanup.json(), {"cancelled": True, "speedRejected": True})
        self.assertEqual(self.client.delete(self.turns, headers=self.headers).json(), {"cancelled": True})

    def test_other_bad_requests_do_not_report_speed_rejection(self):
        self.turn["speed"] = "fast"
        for body in (b"private details", b'{"error":{"param":"reasoning.effort"}}'):
            with self.subTest(body=body):
                headers = self.authorize()
                self.reply = httpx.Response(400, content=body)
                result = self.send(headers)
                self.assertIn("OpenAI API request failed.", result.text)
                self.assertNotIn("private details", result.text)
                self.assertEqual(self.client.delete(self.turns, headers=headers).json(), {"cancelled": True})

    def test_only_the_authorized_intelligence_level_reaches_the_api(self):
        self.turn["effort"] = "high"
        result = self.send(self.authorize(), reasoning={"effort": "low", "summary": "auto"})
        self.assertEqual(result.status_code, 200)
        self.assertEqual(json.loads(self.requests[0].content)["reasoning"], {"effort": "high"})

    def test_unsupported_intelligence_level_is_rejected_before_authorization(self):
        self.turn["effort"] = "minimal"
        self.assertEqual(self.client.post(self.turns, json=self.turn).status_code, 400)
        self.models.assert_not_called()
        self.assertFalse(self.requests)

    def test_cancellation_and_expiry_prevent_inference(self):
        headers = self.authorize()
        self.assertTrue(self.client.delete(self.turns, headers=headers).is_success)
        self.assertEqual(self.send(headers).status_code, 401)
        with patch.object(codex_api, "monotonic", return_value=100) as clock:
            headers = self.authorize()
            clock.return_value = 221
            self.assertEqual(self.send(headers).status_code, 401)
        self.assertFalse(self.requests)

    def test_unavailable_model_local_chat_and_browser_requests_are_rejected(self):
        for headers in ({"origin": "http://localhost:3000"}, {"host": "example.test"}):
            self.assertEqual(self.client.post(self.turns, json=self.turn, headers=headers).status_code, 403)
        self.route.return_value["localOnly"] = True
        self.assertEqual(self.client.post(self.turns, json=self.turn).status_code, 409)
        self.key.assert_not_called()
        self.route.return_value["localOnly"] = False
        self.models.return_value = set()
        self.assertEqual(self.client.post(self.turns, json=self.turn).status_code, 409)
        self.assertFalse(self.requests)

    def test_model_changes_and_non_text_inputs_consume_the_grant(self):
        for changes in ({"model": "gpt-6-sol"}, {"stream": False}, {"input": [{"type": "function_call"}]}):
            headers = self.authorize()
            self.assertEqual(self.send(headers, **changes).status_code, 400)
            self.assertEqual(self.send(headers).status_code, 401)
        self.assertFalse(self.requests)

    def test_followup_rechecks_history_and_key_before_inference(self):
        self.turn["previousTurnId"] = str(uuid4())
        self.route.return_value["exists"] = True
        self.load.return_value = {
            "connection": "openai-api", "mode": "codex", "localOnly": False,
            "model": "gpt-6-sol", "projectId": self.turn["projectId"],
            "exchanges": [{"id": self.turn["previousTurnId"], "model": "gpt-6-sol"}],
        }
        headers = self.authorize()
        self.key.return_value = "replacement-key"
        self.assertEqual(self.send(headers).status_code, 409)
        headers = self.authorize()
        self.load.return_value["exchanges"].append({"id": str(uuid4()), "model": "gpt-6-sol"})
        self.assertEqual(self.send(headers).status_code, 409)
        self.assertFalse(self.requests)

    def test_upstream_error_body_is_private(self):
        self.reply = httpx.Response(403, text="denied synthetic-key")
        result = self.send(self.authorize())
        self.assertNotIn("synthetic-key", result.text)
        self.assertIn("error", result.text)
