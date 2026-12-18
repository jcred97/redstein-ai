import httpx

from app.ai.identity import chat_identity
from app.core.config import OLLAMA_BASE_URL, OLLAMA_MODEL


async def ask_ollama(
    message: str,
    memories: list[dict],
    history: list[dict],
) -> str:
    # Convert structured memories into text the model can read.
    memory_context = "\n".join(
        f"- {memory['title']}: {memory['content']}" for memory in memories
    )
    system_content = f"""
{chat_identity("Ollama", OLLAMA_MODEL)}

This chat runs locally on the user's PC.
If asked who built Redstein, credit John Carlo for the personal assistant project.
Use recent conversation context to understand follow-ups.
Use saved memories only when relevant to the user's request.

Saved memories:
{memory_context if memory_context else "- No saved memories yet."}
""".strip()

    # Ollama chat expects role-based messages: system, previous turns, latest user.
    messages = [{"role": "system", "content": system_content}]
    messages.extend(history)
    messages.append({"role": "user", "content": message})

    # Call Ollama's local HTTP API and wait for a complete response.
    async with httpx.AsyncClient(timeout=60) as client:
        response = await client.post(
            f"{OLLAMA_BASE_URL}/api/chat",
            json={
                "model": OLLAMA_MODEL,
                "messages": messages,
                "stream": False,
            },
        )
        response.raise_for_status()
        data = response.json()
        return data.get("message", {}).get("content", "")
