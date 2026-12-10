import asyncio
import hashlib
import json
from uuid import UUID

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app.ai.chat_context import prepare_history, validate_summary
from app.ai.openai_client import OPENAI_MODEL, RESPONSES_URL, is_supported_chat_model, openai_payload, reasoning_efforts
from app.ai.search_citations import message_text, response_text
from app.api.providers import read_openai_key
from app.db.session import get_connection

router = APIRouter(prefix="/api", tags=["ask"])
STREAM_TYPE = "application/x-ndjson"


class AskRequest(BaseModel):
    question: str
    model: str = OPENAI_MODEL
    reasoning_effort: str | None = None
    chat_id: UUID | None = None
    turn_id: UUID | None = None


def active_history(body: AskRequest, question: str) -> list[dict[str, str]]:
    if body.chat_id is None and body.turn_id is None:
        return []
    if body.chat_id is None or body.turn_id is None:
        raise HTTPException(400, "Send both the chat ID and the turn ID.")

    with get_connection() as connection:
        current = connection.execute(
            """SELECT m.id, m.conversation_id, m.content, m.desktop_model FROM messages m
               JOIN conversations c ON c.id = m.conversation_id
               WHERE c.desktop_id = ? AND m.desktop_turn_id = ? AND m.role = 'user'""",
            (str(body.chat_id), str(body.turn_id)),
        ).fetchone()
        if current is None:
            raise HTTPException(404, "This message could not be found in the selected chat.")
        if question != current["content"]:
            raise HTTPException(409, "The question does not match the saved message.")
        if current["desktop_model"] is not None and body.model != current["desktop_model"]:
            raise HTTPException(409, "The selected model does not match the saved message.")

        rows = connection.execute(
            """SELECT role, content FROM messages
               WHERE conversation_id = ? AND id < ? AND role IN ('user', 'assistant')
               ORDER BY id""",
            (current["conversation_id"], current["id"]),
        ).fetchall()
    return [dict(row) for row in rows]


def check_openai_status(status: int, error_code: str | None = None):
    if error_code == "context_length_exceeded":
        raise HTTPException(413, "This message and the latest exchange exceed the model's limit. Shorten the message or start a new chat.")
    if status in (401, 403, 404):
        raise HTTPException(400, "Check your OpenAI key in Settings or choose another model.")
    if status == 429:
        raise HTTPException(429, "OpenAI reached a usage limit. Check your billing or try again later.")
    if status != 200:
        raise HTTPException(502, "OpenAI could not complete the request. Try again.")


def stream_record(**fields):
    return json.dumps(fields) + "\n"


async def check_response(response: httpx.Response):
    code = None
    if response.status_code == 400:
        await response.aread()
        try:
            code = response.json()["error"]["code"]
        except (ValueError, KeyError, TypeError):
            pass
    check_openai_status(response.status_code, code)


async def stream_reply(key: str, payload: dict):
    searching = False
    sent = ""
    last_message = None
    try:
        async with httpx.AsyncClient(timeout=120) as client, client.stream(
            "POST", RESPONSES_URL,
            headers={"Authorization": f"Bearer {key}"},
            json={**payload, "stream": True},
        ) as response:
            await check_response(response)
            async for line in response.aiter_lines():
                if not line.startswith("data:"):
                    continue
                data = line[5:].strip()
                if data == "[DONE]":
                    break
                chunk = json.loads(data)
                kind = chunk["type"]
                item = chunk.get("item", {})
                if kind in ("response.failed", "response.incomplete", "error"):
                    error = chunk.get("response", {}).get("error") or chunk
                    if error.get("code") in ("rate_limit_exceeded", "insufficient_quota"):
                        check_openai_status(429)
                    if error.get("code") == "context_length_exceeded":
                        check_openai_status(400, error["code"])
                    raise HTTPException(502, "OpenAI could not finish the reply. Try again.")
                if not searching and (kind.startswith("response.web_search_call.")
                                      or item.get("type") == "web_search_call"):
                    searching = True
                    yield stream_record(status="searching")
                if not searching and kind in ("response.output_text.delta", "response.refusal.delta"):
                    message = chunk.get("output_index", 0)
                    separator = "\n\n" if sent and last_message != message else ""
                    delta = separator + chunk["delta"]
                    last_message = message
                    sent += delta
                    yield stream_record(delta=delta)
                elif searching and kind == "response.output_item.done" and item["type"] == "message":
                    message = chunk.get("output_index", 0)
                    if message != last_message:
                        delta = ("\n\n" if sent else "") + message_text(item)
                        last_message = message
                        sent += delta
                        yield stream_record(delta=delta)
                elif kind == "response.completed":
                    reply = response_text(chunk["response"])
                    if not reply.strip():
                        raise HTTPException(502, "OpenAI returned no text. Try again.")
                    if not reply.startswith(sent):
                        raise HTTPException(502, "OpenAI returned inconsistent reply text. Try again.")
                    if len(reply) > len(sent):
                        yield stream_record(delta=reply[len(sent):])
                    yield stream_record(done=True, reply=reply)
                    return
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
        RESPONSES_URL,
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


async def request_text(request: Request | None, client: httpx.AsyncClient, key: str, payload: dict) -> str:
    try:
        if request is None:
            response = await client.post(RESPONSES_URL, headers={"Authorization": f"Bearer {key}"}, json=payload)
        else:
            response = await post_until_disconnect(request, client, key, payload)
    except httpx.TimeoutException:
        raise HTTPException(504, "OpenAI took too long to reply. Try again.") from None
    except httpx.RequestError:
        raise HTTPException(502, "Could not reach OpenAI. Try again.") from None

    await check_response(response)

    try:
        result = response.json()
        if result.get("status") != "completed":
            raise HTTPException(502, "OpenAI could not finish the reply. Try again.")
        reply = response_text(result)
    except (AttributeError, IndexError, KeyError, TypeError, ValueError):
        reply = None
    if not isinstance(reply, str) or not reply.strip():
        raise HTTPException(502, "OpenAI returned no text. Try again.")
    return reply.strip()


def chat_context_updates(chat_id, history, question, request, client, key):
    def cache_key(payload):
        digest = hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()
        return str(chat_id), digest

    def cached_summary(payload):
        with get_connection() as connection:
            saved = connection.execute(
                "SELECT summary FROM desktop_chat_summaries WHERE chat_id = ? AND input_hash = ?",
                cache_key(payload),
            ).fetchone()
        return saved["summary"] if saved else None

    async def summarize(payload):
        summary = validate_summary(await request_text(request, client, key, payload))
        with get_connection() as connection:
            connection.execute(
                """INSERT OR IGNORE INTO desktop_chat_summaries(chat_id, input_hash, summary)
                   SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM conversations WHERE desktop_id = ?)""",
                (*cache_key(payload), summary, str(chat_id)),
            )
        return summary

    return prepare_history(history, question, summarize, cached_summary=cached_summary)


async def stream_chat(chat_id, history, question, key, model, reasoning_effort=None):
    try:
        async with httpx.AsyncClient(timeout=120) as client:
            async for update in chat_context_updates(chat_id, history, question, None, client, key):
                if isinstance(update, str):
                    yield stream_record(status=update)
                else:
                    payload = openai_payload(question, update, model, reasoning_effort)
                    async for record in stream_reply(key, payload):
                        yield record
    except HTTPException as error:
        yield stream_record(error=error.detail)
    except ValueError as error:
        yield stream_record(error=str(error))


@router.post("/ask")
async def ask_redstein(body: AskRequest, request: Request):
    question = body.question.strip()
    if not question:
        raise HTTPException(400, "Enter a message for Redstein.")
    if not is_supported_chat_model(body.model):
        raise HTTPException(400, "Choose a supported chat model.")
    if body.reasoning_effort is not None and body.reasoning_effort not in reasoning_efforts(body.model):
        raise HTTPException(400, "Choose a reasoning level supported by this model.")

    history = active_history(body, question)
    key = read_openai_key()
    if STREAM_TYPE in request.headers.get("accept", ""):
        stream = stream_chat(body.chat_id, history, question, key, body.model, body.reasoning_effort)
        return StreamingResponse(stream, media_type=STREAM_TYPE)
    async with httpx.AsyncClient(timeout=120) as client:
        try:
            async for update in chat_context_updates(body.chat_id, history, question, request, client, key):
                if isinstance(update, list):
                    payload = openai_payload(question, update, body.model, body.reasoning_effort)
                    return {"reply": await request_text(request, client, key, payload)}
        except ValueError as error:
            raise HTTPException(502, str(error)) from None
