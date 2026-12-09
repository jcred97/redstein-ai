import asyncio
import json

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app.api.providers import read_openai_key

router = APIRouter(prefix="/api", tags=["ask"])
OPENAI_URL = "https://api.openai.com/v1/chat/completions"
STREAM_TYPE = "application/x-ndjson"


class AskRequest(BaseModel):
    question: str


def openai_payload(question: str):
    return {
        "model": "gpt-4.1-mini",
        "messages": [{"role": "user", "content": question}],
        "store": False,
    }


def check_openai_status(status: int):
    if status in (401, 403, 404):
        raise HTTPException(400, "Check your OpenAI key and its access to gpt-4.1-mini in Settings.")
    if status == 429:
        raise HTTPException(429, "OpenAI reached a usage limit. Check your billing or try again later.")
    if status != 200:
        raise HTTPException(502, "OpenAI could not complete the request. Try again.")


def stream_record(**fields):
    return json.dumps(fields) + "\n"


async def stream_reply(key: str, question: str):
    has_text = False
    try:
        async with httpx.AsyncClient(timeout=60) as client, client.stream(
            "POST", OPENAI_URL,
            headers={"Authorization": f"Bearer {key}"},
            json={**openai_payload(question), "stream": True},
        ) as response:
            check_openai_status(response.status_code)
            async for line in response.aiter_lines():
                if not line.startswith("data:"):
                    continue
                data = line[5:].strip()
                if data == "[DONE]":
                    if not has_text:
                        raise HTTPException(502, "OpenAI returned no text. Try again.")
                    yield stream_record(done=True)
                    return
                chunk = json.loads(data)
                if chunk.get("error"):
                    raise HTTPException(502, "OpenAI could not finish the reply. Try again.")
                choices = chunk["choices"]
                if not choices:
                    continue
                delta = choices[0]["delta"]
                text = delta.get("content") or delta.get("refusal")
                if text:
                    if not isinstance(text, str):
                        raise ValueError("Invalid text delta")
                    has_text = has_text or bool(text.strip())
                    yield stream_record(delta=text)
            raise HTTPException(502, "The reply ended early. Try again.")
    except HTTPException as error:
        yield stream_record(error=error.detail)
    except httpx.TimeoutException:
        yield stream_record(error="OpenAI took too long to reply. Try again.")
    except httpx.RequestError:
        yield stream_record(error="Could not reach OpenAI. Try again.")
    except (AttributeError, IndexError, KeyError, TypeError, ValueError):
        yield stream_record(error="OpenAI returned an unreadable reply. Try again.")


async def wait_for_disconnect(request: Request):
    while True:
        event = await request.receive()
        if event["type"] == "http.disconnect":
            return


async def post_until_disconnect(request: Request, client: httpx.AsyncClient, key: str, question: str):
    outgoing = asyncio.create_task(client.post(
        OPENAI_URL,
        headers={"Authorization": f"Bearer {key}"},
        json=openai_payload(question),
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
    if STREAM_TYPE in request.headers.get("accept", ""):
        return StreamingResponse(stream_reply(key, question), media_type=STREAM_TYPE)

    try:
        async with httpx.AsyncClient(timeout=60) as client:
            response = await post_until_disconnect(request, client, key, question)
    except httpx.TimeoutException:
        raise HTTPException(504, "OpenAI took too long to reply. Try again.") from None
    except httpx.RequestError:
        raise HTTPException(502, "Could not reach OpenAI. Try again.") from None

    check_openai_status(response.status_code)

    try:
        message = response.json()["choices"][0]["message"]
        reply = message.get("content") or message.get("refusal")
    except (AttributeError, IndexError, KeyError, TypeError, ValueError):
        reply = None
    if not isinstance(reply, str) or not reply.strip():
        raise HTTPException(502, "OpenAI returned no text. Try again.")
    return {"reply": reply.strip()}
