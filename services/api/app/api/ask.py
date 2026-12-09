import asyncio
import json
from uuid import UUID

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app.ai.openai_client import OPENAI_URL, openai_payload
from app.api.providers import read_openai_key
from app.db.session import get_connection

router = APIRouter(prefix="/api", tags=["ask"])
STREAM_TYPE = "application/x-ndjson"
HISTORY_TURNS = 5
HISTORY_CHARACTERS = 12_000


class AskRequest(BaseModel):
    question: str
    chat_id: UUID | None = None
    turn_id: UUID | None = None


def recent_history(body: AskRequest, question: str) -> list[dict[str, str]]:
    if body.chat_id is None and body.turn_id is None:
        return []
    if body.chat_id is None or body.turn_id is None:
        raise HTTPException(400, "Send both the chat ID and the turn ID.")

    with get_connection() as connection:
        current = connection.execute(
            """SELECT m.id, m.conversation_id, m.content FROM messages m
               JOIN conversations c ON c.id = m.conversation_id
               WHERE c.desktop_id = ? AND m.desktop_turn_id = ? AND m.role = 'user'""",
            (str(body.chat_id), str(body.turn_id)),
        ).fetchone()
        if current is None:
            raise HTTPException(404, "This message could not be found in the selected chat.")
        if question != current["content"]:
            raise HTTPException(409, "The question does not match the saved message.")

        rows = connection.execute(
            """SELECT substr(q.content, 1, ?) AS question, substr(r.content, 1, ?) AS reply
               FROM messages q JOIN messages r
                 ON r.conversation_id = q.conversation_id AND r.desktop_turn_id = q.desktop_turn_id
               WHERE q.conversation_id = ? AND q.role = 'user' AND r.role = 'assistant'
                 AND q.id < ? AND r.id < ? AND trim(r.content, char(9, 10, 13, 32)) != ''
               ORDER BY q.id DESC LIMIT ?""",
            (HISTORY_CHARACTERS, HISTORY_CHARACTERS, current["conversation_id"],
             current["id"], current["id"], HISTORY_TURNS),
        ).fetchall()

    remaining = HISTORY_CHARACTERS
    turns = []
    for row in rows:
        if remaining < 2:
            break
        reply_reserve = min(len(row["reply"]), remaining // 2)
        prompt = row["question"][:remaining - reply_reserve]
        answer = row["reply"][:remaining - len(prompt)]
        turns.append(({"role": "user", "content": prompt}, {"role": "assistant", "content": answer}))
        remaining -= len(prompt) + len(answer)
    return [message for turn in reversed(turns) for message in turn]


def check_openai_status(status: int):
    if status in (401, 403, 404):
        raise HTTPException(400, "Check your OpenAI key and its access to gpt-4.1-mini in Settings.")
    if status == 429:
        raise HTTPException(429, "OpenAI reached a usage limit. Check your billing or try again later.")
    if status != 200:
        raise HTTPException(502, "OpenAI could not complete the request. Try again.")


def stream_record(**fields):
    return json.dumps(fields) + "\n"


async def stream_reply(key: str, payload: dict):
    has_text = False
    try:
        async with httpx.AsyncClient(timeout=60) as client, client.stream(
            "POST", OPENAI_URL,
            headers={"Authorization": f"Bearer {key}"},
            json={**payload, "stream": True},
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


async def post_until_disconnect(request: Request, client: httpx.AsyncClient, key: str, payload: dict):
    outgoing = asyncio.create_task(client.post(
        OPENAI_URL,
        headers={"Authorization": f"Bearer {key}"},
        json=payload,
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

    payload = openai_payload(question, recent_history(body, question))
    key = read_openai_key()
    if STREAM_TYPE in request.headers.get("accept", ""):
        return StreamingResponse(stream_reply(key, payload), media_type=STREAM_TYPE)

    try:
        async with httpx.AsyncClient(timeout=60) as client:
            response = await post_until_disconnect(request, client, key, payload)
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
