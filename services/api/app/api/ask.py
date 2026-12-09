import asyncio

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from app.api.providers import read_openai_key

router = APIRouter(prefix="/api", tags=["ask"])


class AskRequest(BaseModel):
    question: str


async def wait_for_disconnect(request: Request):
    while True:
        event = await request.receive()
        if event["type"] == "http.disconnect":
            return


async def post_until_disconnect(request: Request, client: httpx.AsyncClient, key: str, question: str):
    outgoing = asyncio.create_task(client.post(
        "https://api.openai.com/v1/chat/completions",
        headers={"Authorization": f"Bearer {key}"},
        json={
            "model": "gpt-4.1-mini",
            "messages": [{"role": "user", "content": question}],
            "store": False,
        },
    ))
    disconnected = asyncio.create_task(wait_for_disconnect(request))
    try:
        done, _ = await asyncio.wait((outgoing, disconnected), return_when=asyncio.FIRST_COMPLETED)
        if disconnected in done:
            await disconnected
            raise HTTPException(499, "The client disconnected.")
        return await outgoing
    finally:
        outgoing.cancel()
        disconnected.cancel()
        await asyncio.gather(outgoing, disconnected, return_exceptions=True)


@router.post("/ask")
async def ask_redstein(body: AskRequest, request: Request):
    question = body.question.strip()
    if not question:
        raise HTTPException(400, "Enter a message for Redstein.")

    key = read_openai_key()
    try:
        async with httpx.AsyncClient(timeout=60) as client:
            response = await post_until_disconnect(request, client, key, question)
    except httpx.TimeoutException:
        raise HTTPException(504, "OpenAI took too long to reply. Try again.") from None
    except httpx.RequestError:
        raise HTTPException(502, "Could not reach OpenAI. Try again.") from None

    if response.status_code in (401, 403, 404):
        raise HTTPException(400, "Check your OpenAI key and its access to gpt-4.1-mini in Settings.")
    if response.status_code == 429:
        raise HTTPException(429, "OpenAI reached a usage limit. Check your billing or try again later.")
    if response.status_code != 200:
        raise HTTPException(502, "OpenAI could not complete the request. Try again.")

    try:
        message = response.json()["choices"][0]["message"]
        reply = message.get("content") or message.get("refusal")
    except (AttributeError, IndexError, KeyError, TypeError, ValueError):
        reply = None
    if not isinstance(reply, str) or not reply.strip():
        raise HTTPException(502, "OpenAI returned no text. Try again.")
    return {"reply": reply.strip()}
