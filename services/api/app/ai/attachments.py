import base64
import binascii
import io
import zipfile

from pydantic import BaseModel, ConfigDict


MAX_BYTES = 10 * 1024 * 1024
MIME_TYPES = {
    "png": "image/png",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "webp": "image/webp",
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "txt": "text/plain",
    "md": "text/markdown",
    "csv": "text/csv",
    "json": "application/json",
}


class Attachment(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    name: str
    mime: str
    data: str


def _matches_signature(extension: str, content: bytes) -> bool:
    if extension == "png":
        return content.startswith(b"\x89PNG\r\n\x1a\n")
    if extension in ("jpg", "jpeg"):
        return content.startswith(b"\xff\xd8\xff")
    if extension == "webp":
        return content.startswith(b"RIFF") and content[8:12] == b"WEBP"
    if extension == "pdf":
        return content.startswith(b"%PDF-")
    if extension == "docx":
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as archive:
                return {"[Content_Types].xml", "word/document.xml"}.issubset(archive.namelist())
        except (zipfile.BadZipFile, UnicodeError, NotImplementedError):
            return False
    return False


def validate_attachments(files: list[Attachment]) -> None:
    if len(files) > 4:
        raise ValueError("Attach up to four files per message.")
    remaining = MAX_BYTES
    text_length = 0
    for file in files:
        stem, _, extension = file.name.lower().rpartition(".")
        if (not stem.strip() or len(file.name) > 255 or not file.name.isprintable()
                or any(char in file.name for char in '/\\:*?"<>|')):
            raise ValueError("Choose a valid file name without a folder path.")
        if MIME_TYPES.get(extension) != file.mime:
            raise ValueError("Unsupported file extension or mismatched file type.")
        if len(file.data) > 4 * ((remaining + 2) // 3):
            raise ValueError("Attachments must total 10 MB or less.")
        try:
            content = base64.b64decode(file.data, validate=True)
        except (binascii.Error, ValueError):
            raise ValueError("Could not decode the attachment.") from None
        if not content:
            raise ValueError("Empty files cannot be attached.")
        remaining -= len(content)
        if remaining < 0:
            raise ValueError("Attachments must total 10 MB or less.")
        if extension in ("txt", "md", "csv", "json"):
            try:
                text = content.decode("utf-8-sig")
            except UnicodeError:
                raise ValueError("Save text files as UTF-8 before attaching them.") from None
            if "\x00" in text:
                raise ValueError("Binary content is not supported in text files.")
            text_length += len(text)
            if text_length > 100_000:
                raise ValueError("Text attachments must total 100,000 characters or fewer.")
        elif not _matches_signature(extension, content):
            raise ValueError("The attachment does not match its file type.")


def attachment_input(file: Attachment) -> dict:
    if file.mime.startswith("text/") or file.mime == "application/json":
        text = base64.b64decode(file.data).decode("utf-8-sig")
        return {"type": "input_text", "text": f"Attached file: {file.name}\n{text}"}
    url = f"data:{file.mime};base64,{file.data}"
    if file.mime.startswith("image/"):
        return {"type": "input_image", "image_url": url}
    return {"type": "input_file", "filename": file.name, "file_data": url}
