import os
import json
import unittest
from unittest.mock import patch

import httpx

from app.ai import llama_client, openai_client
from app.core.config import ROOT_DIR


class ChatIdentityTests(unittest.IsolatedAsyncioTestCase):
    def test_ask_uses_native_low_verbosity_only_for_known_families(self):
        for model in ("gpt-6.3-astra-2026-12-01", "gpt-6.2-sol", "gpt-6-luna", "gpt-6.1-terra"):
            with self.subTest(model=model):
                payload = openai_client.openai_payload("Hi", [], model, "high")
                self.assertEqual(payload["text"], {"verbosity": "low"})
                self.assertEqual(payload["reasoning"], {"effort": "high"})
        for model in ("gpt-6-mini", "gpt-6", "gpt-7-sol"):
            with self.subTest(model=model):
                payload = openai_client.openai_payload("Hi", [], model)
                self.assertNotIn("text", payload)
                self.assertIn(openai_client.ASK_INSTRUCTIONS, payload["instructions"])

    async def test_chat_providers_share_identity_and_keep_their_own_context(self):
        identity = (ROOT_DIR / "shared" / "redstein-identity.txt").read_text(encoding="utf-8").strip()
        ask_style = (ROOT_DIR / "shared" / "ask-instructions.txt").read_text(encoding="utf-8").strip()
        self.assertTrue(identity.startswith("You are Redstein."))
        history = [{"role": "assistant", "content": "Hello"}]
        question = "Who are you?"
        inputs = [*history, {"role": "user", "content": question}]

        api = openai_client.openai_payload(question, history, "gpt-6.2-sol", "medium")
        self.assertEqual(api["input"], inputs)
        self.assertTrue(api["instructions"].startswith(identity))
        self.assertIn(ask_style, api["instructions"])
        self.assertIn("OpenAI API", api["instructions"])
        self.assertIn(api["model"], api["instructions"])
        self.assertIn("web search", api["instructions"])
        self.assertNotIn("Saved memories", api["instructions"])
        self.assertNotIn("John Carlo", api["instructions"])

        model = 'local"model\nlabel'
        response = httpx.Response(200, request=httpx.Request("POST", "http://localhost"),
                                  json={"choices": [{"message": {"content": "OK"}, "finish_reason": "stop"}]})
        config = {"REDSTEIN_LLAMA_PORT": "8111", "REDSTEIN_LLAMA_API_KEY": "fake", "REDSTEIN_LLAMA_MODEL": model}
        with patch.dict(os.environ, config), patch.object(
            httpx.AsyncClient, "post", return_value=response
        ) as post:
            await llama_client.ask_llama(question, [{"title": "Preference", "content": "Tea"}], history)
        system, *messages = post.await_args.kwargs["json"]["messages"]
        self.assertEqual(messages, inputs)
        self.assertEqual(system["role"], "system")
        self.assertTrue(system["content"].startswith(identity))
        self.assertNotIn(ask_style, system["content"])
        self.assertIn("llama.cpp", system["content"])
        self.assertIn(json.dumps(model), system["content"])
        self.assertIn("Preference: Tea", system["content"])
        self.assertNotIn("web search", system["content"])
