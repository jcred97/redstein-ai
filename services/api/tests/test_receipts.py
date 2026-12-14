import json
import unittest
from unittest.mock import patch

import httpx
from fastapi import FastAPI, HTTPException

from app.ai import receipts
from app.api import providers

MODELS = "/api/providers/openai/receipt-models"
SCAN = "/api/providers/openai/receipt-scan"
IMAGE = (
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ"
    "AAAADUlEQVQIW2P4//8/AwAI/AL+KDvL0AAAAABJRU5ErkJggg=="
)
REQUEST = {"model": "gpt-6.3-astra", "image": IMAGE}


def response(**fields):
    result = dict.fromkeys(receipts.FIELDS)
    result.update(fields)
    return httpx.Response(200, json={
        "status": "completed",
        "output": [{"type": "message", "content": [{"type": "output_text", "text": json.dumps(result)}]}],
    })


class ReceiptTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        app = FastAPI()
        app.include_router(providers.router)
        self.client = await self.enterAsyncContext(
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")
        )
        self.key = self.enterContext(patch.object(providers, "read_openai_key", return_value="test-key"))
        self.get = self.enterContext(patch.object(httpx.AsyncClient, "get"))
        self.post = self.enterContext(patch.object(httpx.AsyncClient, "post"))
        self.get.return_value = httpx.Response(200, json={"data": [{"id": REQUEST["model"]}]})

    async def test_model_list_shows_only_available_gpt_6_and_newer_models_in_chat_order(self):
        ids = [
            "gpt-6-luna", "gpt-5.5", "gpt-5.4-mini", "gpt-5.4", "gpt-6.3-astra", "gpt-6.3-astra",
            "gpt-6.10-sol", "gpt-7", "gpt-6-realtime", "gpt-6-image", "gpt-image-1", "unknown",
        ]
        self.get.return_value = httpx.Response(200, json={"data": [{"id": model} for model in ids]})
        result = await self.client.request("GET", MODELS)
        self.assertEqual(result.json(), {"models": ["gpt-7", "gpt-6.10-sol", "gpt-6.3-astra", "gpt-6-luna"]})
        self.get.assert_awaited_once_with(
            "https://api.openai.com/v1/models", headers={"Authorization": "Bearer test-key"}
        )
        self.post.assert_not_awaited()

    async def test_explicit_scan_sends_only_receipt_and_returns_normalized_suggestions(self):
        self.post.return_value = response(
            merchant=" Sample Cafe ", amount="19.5", date="2026-12-15", time="15:31",
            paymentMethod="Debit card", bank="BPI",
        )
        result = await self.client.request("POST", SCAN, json=REQUEST)
        self.assertEqual(result.json(), {"suggestions": {
            "merchant": "Sample Cafe", "amount": "19.50", "date": "2026-12-15", "time": "15:31",
            "paymentMethod": "Debit card", "bank": "BPI",
        }})
        self.post.assert_awaited_once()
        args, kwargs = self.post.await_args
        self.assertEqual(args, ("https://api.openai.com/v1/responses",))
        self.assertEqual(kwargs["headers"], {"Authorization": "Bearer test-key"})
        payload = kwargs["json"]
        self.assertEqual(payload["model"], "gpt-6.3-astra")
        self.assertIs(payload["store"], False)
        self.assertNotIn("tools", payload)
        self.assertEqual(payload["input"], [{
            "role": "user", "content": [{"type": "input_image", "image_url": IMAGE, "detail": "high"}],
        }])
        self.assertTrue(payload["text"]["format"]["strict"])

    async def test_unsupported_model_or_invalid_image_never_contacts_provider(self):
        for body in [
            {**REQUEST, "model": "gpt-5.5"}, {**REQUEST, "model": "gpt-6-realtime"},
            {**REQUEST, "model": "unknown"}, {**REQUEST, "image": "https://example.com/image.jpg"},
            {**REQUEST, "image": "data:image/png;base64,not base64"},
            {**REQUEST, "image": IMAGE.replace("image/png", "image/webp")},
            {**REQUEST, "extra": "sensitive"},
        ]:
            result = await self.client.request("POST", SCAN, json=body)
            self.assertEqual(result.status_code, 400)
            self.assertNotIn(IMAGE, result.text)
        with patch.object(providers, "MAX_REQUEST_BYTES", 32):
            result = await self.client.request("POST", SCAN, json=REQUEST)
            self.assertEqual(result.status_code, 413)
        self.get.assert_not_awaited()
        self.post.assert_not_awaited()

    async def test_revoked_access_and_missing_key_never_upload(self):
        self.get.return_value = httpx.Response(200, json={"data": [{"id": "gpt-6-luna"}]})
        result = await self.client.request("POST", SCAN, json=REQUEST)
        self.assertEqual(result.status_code, 409)
        self.key.side_effect = HTTPException(409, "Connect OpenAI in Settings first.")
        result = await self.client.request("POST", SCAN, json=REQUEST)
        self.assertEqual(result.status_code, 409)
        self.get.assert_awaited_once()
        self.post.assert_not_awaited()

    async def test_invalid_suggestions_do_not_reach_editor(self):
        self.post.return_value = response(
            title="Coffee", amount="21474836.48", paymentMethod="Cash", bank="BPI",
            date="2026-02-29", time="25:12", merchant="Account 1234 5678",
        )
        result = await self.client.request("POST", SCAN, json=REQUEST)
        self.assertEqual(result.json(), {"suggestions": {"title": "Coffee", "paymentMethod": "Cash"}})

    async def test_provider_failures_and_bad_output_do_not_echo_private_details(self):
        for reply, code in [
            (httpx.Response(429, text="test-key"), 429),
            (httpx.Response(200, json={"status": "incomplete"}), 502),
            (response(title=123, merchant=IMAGE), 502),
            (response(extra="test-key"), 502),
        ]:
            self.post.return_value = reply
            result = await self.client.request("POST", SCAN, json=REQUEST)
            self.assertEqual(result.status_code, code)
            self.assertNotIn("test-key", result.text)
            self.assertNotIn(IMAGE, result.text)
