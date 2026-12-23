from datetime import datetime, timezone
from uuid import UUID, uuid4

from app.db.session import get_connection


class DocumentNotFound(Exception):
    pass


class DocumentConflict(Exception):
    pass


def list_documents():
    with get_connection() as connection:
        rows = connection.execute(
            """SELECT id, title, updated_at AS updatedAt, version FROM desktop_canvas_documents
               ORDER BY updated_at DESC, rowid DESC"""
        )
        return [dict(row) for row in rows]


def _document(connection, document_id: UUID):
    row = connection.execute(
        """SELECT id, title, content, updated_at AS updatedAt, version
           FROM desktop_canvas_documents WHERE id = ?""", (str(document_id),),
    ).fetchone()
    return dict(row) if row else None


def get_document(document_id: UUID):
    with get_connection() as connection:
        return _document(connection, document_id)


def create_document(title: str, content: str):
    document_id = uuid4()
    with get_connection() as connection:
        connection.execute(
            "INSERT INTO desktop_canvas_documents(id, title, content, updated_at) VALUES (?, ?, ?, ?)",
            (str(document_id), title, content, datetime.now(timezone.utc).isoformat()),
        )
        return _document(connection, document_id)


def _check_version(connection, document_id: UUID, version: int):
    row = connection.execute(
        "SELECT version FROM desktop_canvas_documents WHERE id = ?", (str(document_id),),
    ).fetchone()
    if row is None:
        raise DocumentNotFound("This document could not be found.")
    if row["version"] != version:
        raise DocumentConflict("This document has changed. Reopen it to see the latest version.")


def update_document(document_id: UUID, title: str, content: str, version: int):
    with get_connection() as connection:
        connection.execute("BEGIN IMMEDIATE")
        _check_version(connection, document_id, version)
        connection.execute(
            """UPDATE desktop_canvas_documents SET title = ?, content = ?, updated_at = ?, version = version + 1
               WHERE id = ?""",
            (title, content, datetime.now(timezone.utc).isoformat(), str(document_id)),
        )
        return _document(connection, document_id)


def delete_document(document_id: UUID, version: int):
    with get_connection() as connection:
        connection.execute("BEGIN IMMEDIATE")
        _check_version(connection, document_id, version)
        connection.execute("DELETE FROM desktop_canvas_documents WHERE id = ?", (str(document_id),))
