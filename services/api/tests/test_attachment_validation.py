import base64
import io
import json
import unittest
import zipfile
from unittest.mock import patch
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.ai import openai_client
from app.ai.attachments import Attachment, MIME_TYPES, validate_attachments
from app.api import ask


def file(name: str, content: bytes) -> Attachment:
    extension = name.rsplit(".", 1)[-1].lower()
    return Attachment(name=name, mime=MIME_TYPES[extension], data=base64.b64encode(content).decode())


class AttachmentValidationTests(unittest.TestCase):
    def test_supported_signatures_and_text_formats(self):
        validate_attachments([
            file("report.PDF", b"%PDF-1.7"), file("photo.jpg", b"\xff\xd8\xff"),
            file("chart.png", b"\x89PNG\r\n\x1a\n"), file("art.webp", b"RIFF1234WEBP"),
        ])
        validate_attachments([file("data." + ext, '"Café"'.encode()) for ext in ("txt", "md", "csv", "json")])
        doc = io.BytesIO()
        with zipfile.ZipFile(doc, "w") as archive:
            archive.writestr("[Content_Types].xml", "<Types/>")
            archive.writestr("word/document.xml", "<document/>")
        validate_attachments([file("notes.docx", doc.getvalue())])

    def test_invalid_content_and_names_are_rejected(self):
        for item in (
            file("bad.txt", b""), file("bad.txt", b"\xff"), file("bad.txt", b"abc\x00"),
            file("../bad.txt", b"a"), file("C:\\bad.txt", b"a"), file("bad\n.txt", b"x"),
            Attachment(name="note.txt", mime="image/png", data="YQ=="),
            Attachment(name="note.txt", mime="text/plain", data="!"),
            Attachment(name="note.exe", mime="text/plain", data="YQ=="),
            *(file("bad." + ext, b"not a document") for ext in ("pdf", "png", "jpeg", "webp", "docx")),
        ):
            with self.subTest(name=item.name), self.assertRaises(ValueError):
                validate_attachments([item])

    def test_limits_apply_to_whole_message(self):
        item = file("a.txt", b"abc")
        with self.assertRaisesRegex(ValueError, "four"):
            validate_attachments([item] * 5)
        with patch("app.ai.attachments.MAX_BYTES", 5):
            validate_attachments([item, file("b.txt", b"xy")])
            with self.assertRaisesRegex(ValueError, "10 MB"):
                validate_attachments([item, item])
        text = file("a.txt", ("é" * 50_000).encode())
        validate_attachments([text, text])
        with self.assertRaisesRegex(ValueError, "100,000"):
            validate_attachments([text, text, item])


class AttachmentRequestTests(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(ask.router)
        self.client = TestClient(app)
        self.chat = uuid4()
        self.turn = uuid4()
        self.body = {"question": "Inspect", "chat_id": str(self.chat), "turn_id": str(self.turn)}
        self.enterContext(patch.object(ask, "read_openai_key", return_value="test"))
        self.history = self.enterContext(patch.object(ask.conversations, "active_history", return_value=[]))
        self.enterContext(patch.object(ask.conversations, "chat_route", return_value={"localOnly": False, "exists": True}))
        self.files = self.enterContext(patch.object(ask.conversations, "turn_attachments"))
        self.provider = self.enterContext(patch.object(openai_client, "request_text", return_value="answer"))

    def test_auto_web_search_keeps_files_scoped_to_current_turn(self):
        image = file("photo.jpg", b"\xff\xd8\xff")
        pdf = file("note.pdf", b"%PDF-1.7")
        self.files.return_value = [
            image.model_dump(), pdf.model_dump(), file("data.txt", b"private text").model_dump(),
        ]
        response = self.client.post("/api/ask", json=self.body)
        self.assertEqual(response.json(), {"reply": "answer"})
        self.files.assert_called_once_with(self.chat, self.turn)
        payload = self.provider.await_args.args[2]
        self.assertIn({"type": "web_search"}, payload["tools"])
        self.assertEqual(payload["tool_choice"], "auto")
        self.assertEqual(payload["input"][-1]["content"], [
            {"type": "input_text", "text": "Inspect"},
            {"type": "input_image", "image_url": "data:image/jpeg;base64," + image.data},
            {"type": "input_file", "filename": "note.pdf", "file_data": "data:application/pdf;base64," + pdf.data},
            {"type": "input_text", "text": "Attached file: data.txt\nprivate text"},
        ])
        self.files.return_value = []
        self.history.return_value = [
            {"role": "user", "content": "Inspect"}, {"role": "assistant", "content": "answer"},
        ]
        followup = dict(self.body, turn_id=str(uuid4()), question="Continue")
        self.assertEqual(self.client.post("/api/ask", json=followup).status_code, 200)
        payload = self.provider.await_args.args[2]
        self.assertEqual(payload["input"], [*self.history.return_value, {"role": "user", "content": "Continue"}])
        self.assertIn({"type": "web_search"}, payload["tools"])
        self.assertEqual(payload["tool_choice"], "auto")

    def test_attachment_stream_reports_web_search_progress(self):
        self.files.return_value = [file("note.txt", b"sample").model_dump()]
        events = [{"status": "searching"}, {"delta": "Answer"}, {"done": True, "reply": "Answer"}]

        async def stream(client, key, payload):
            self.assertIn({"type": "web_search"}, payload["tools"])
            self.assertEqual(payload["tool_choice"], "auto")
            self.assertIn("sample", payload["input"][-1]["content"][1]["text"])
            for event in events:
                yield event

        with patch.object(openai_client, "stream_reply", stream):
            response = self.client.post("/api/ask", json=self.body, headers={"Accept": ask.STREAM_TYPE})
        self.assertEqual([json.loads(row) for row in response.iter_lines()], events)

    def test_invalid_saved_files_never_reach_provider(self):
        self.files.return_value = [file("bad.pdf", b"private text").model_dump()]
        response = self.client.post("/api/ask", json=self.body)
        self.assertEqual(response.status_code, 400)
        self.assertNotIn("private text", response.text)
        self.provider.assert_not_called()

    def test_inactive_turn_never_loads_files(self):
        self.history.side_effect = ask.conversations.TurnConflict("Turn changed")
        self.assertEqual(self.client.post("/api/ask", json=self.body).status_code, 409)
        self.files.assert_not_called()
        self.provider.assert_not_called()
