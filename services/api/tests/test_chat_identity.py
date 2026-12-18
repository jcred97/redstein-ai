import json
import unittest
from unittest.mock import patch

import httpx

from app.ai import ollama_client, openai_client
from app.core.config import ROOT_DIR


class ChatIdentityTests(unittest.IsolatedAsyncioTestCase):
    async def test_chat_providers_share_identity_and_keep_their_own_context(self):
        identity = (ROOT_DIR / "shared" / "redstein-identity.txt").read_text(encoding="utf-8").strip()
        self.assertTrue(identity.startswith("You are Redstein."))
        history = [{"role": "assistant", "content": "Hello"}]
        question = "Who are you?"
        inputs = [*history, {"role": "user", "content": question}]

        api = openai_client.openai_payload(question, history, "gpt-6.2-sol", "medium")
        self.assertEqual(api["input"], inputs)
        self.assertTrue(api["instructions"].startswith(identity))
        self.assertIn("OpenAI API", api["instructions"])
        self.assertIn(api["model"], api["instructions"])
        self.assertIn("web search", api["instructions"])
        self.assertNotIn("Saved memories", api["instructions"])
        self.assertNotIn("John Carlo", api["instructions"])

        model = 'local"model\nlabel'
        response = httpx.Response(200, request=httpx.Request("POST", "http://localhost"),
                                  json={"message": {"content": "OK"}})
        with patch.object(ollama_client, "OLLAMA_MODEL", model), patch.object(
            httpx.AsyncClient, "post", return_value=response
        ) as post:
            await ollama_client.ask_ollama(question, [{"title": "Preference", "content": "Tea"}], history)
        system, *messages = post.await_args.kwargs["json"]["messages"]
        self.assertEqual(messages, inputs)
        self.assertEqual(system["role"], "system")
        self.assertTrue(system["content"].startswith(identity))
        self.assertIn("Ollama", system["content"])
        self.assertIn(json.dumps(model), system["content"])
        self.assertIn("Preference: Tea", system["content"])
        self.assertNotIn("web search", system["content"])
