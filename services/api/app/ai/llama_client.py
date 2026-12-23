import os

import httpx

from app.ai.identity import chat_identity


class LocalChatUnavailable(Exception):
    pass


async def ask_llama(message: str, memories: list[dict], history: list[dict]) -> str:
    port = os.getenv("REDSTEIN_LLAMA_PORT", "")
    key = os.getenv("REDSTEIN_LLAMA_API_KEY", "")
    model = os.getenv("REDSTEIN_LLAMA_MODEL", "").strip() or "redstein-standard"
    if (not port.isascii() or not port.isdecimal() or len(port) > 5 or not 1 <= int(port) <= 65535
            or not key.strip() or not key.isascii() or not key.isprintable()):
        raise LocalChatUnavailable("Start the local llama.cpp browser service to use chat.")

    memory_context = "\n".join(f"- {item['title']}: {item['content']}" for item in memories)
    system = f"""
{chat_identity("llama.cpp", model)}

This chat runs locally on the user's PC.
If asked who built Redstein, credit John Carlo for the personal assistant project.
Use recent conversation context to understand follow-ups.
Use saved memories only when relevant to the user's request.

Saved memories:
{memory_context if memory_context else "- No saved memories yet."}
""".strip()
    messages = [{"role": "system", "content": system}, *history, {"role": "user", "content": message}]
    try:
        async with httpx.AsyncClient(timeout=180, trust_env=False, follow_redirects=False) as client:
            response = await client.post(
                f"http://127.0.0.1:{int(port)}/v1/chat/completions",
                headers={"Authorization": f"Bearer {key}"},
                json={"model": model, "messages": messages, "stream": False,
                      "chat_template_kwargs": {"enable_thinking": False}},
            )
            response.raise_for_status()
            choice = response.json()["choices"][0]
            reply = choice["message"]["content"]
            if choice["finish_reason"] == "stop" and isinstance(reply, str) and reply.strip():
                return reply
    except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError):
        raise LocalChatUnavailable("Could not get a reply from the local llama.cpp browser service.") from None
    raise LocalChatUnavailable("The local model did not complete the reply.")
