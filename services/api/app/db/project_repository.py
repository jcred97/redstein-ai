import base64
import sqlite3
from datetime import datetime, timezone
from uuid import UUID, uuid4

from app.ai.attachments import Attachment, validate_attachments
from app.db.session import get_connection


class ProjectNotFound(Exception):
    pass


class DuplicateProject(Exception):
    pass


class DocumentConflict(Exception):
    pass


def require_project(connection, project_id: UUID | None) -> str | None:
    if project_id is None:
        return None
    row = connection.execute("SELECT id FROM desktop_projects WHERE id = ?", (str(project_id),)).fetchone()
    if row is None:
        raise ProjectNotFound("This project could not be found.")
    return row["id"]


def list_projects():
    with get_connection() as connection:
        rows = connection.execute("SELECT id, name FROM desktop_projects ORDER BY name_key")
        return [dict(row) for row in rows]


def save_project(name: str, project_id: UUID | None = None):
    try:
        with get_connection() as connection:
            if project_id is None:
                project_id = uuid4()
                connection.execute(
                    "INSERT INTO desktop_projects (id, name, name_key) VALUES (?, ?, ?)",
                    (str(project_id), name, name.casefold()),
                )
            else:
                updated = connection.execute(
                    "UPDATE desktop_projects SET name = ?, name_key = ? WHERE id = ?",
                    (name, name.casefold(), str(project_id)),
                )
                if not updated.rowcount:
                    raise ProjectNotFound("This project could not be found.")
    except sqlite3.IntegrityError:
        raise DuplicateProject("A project with that name already exists.") from None
    return {"id": str(project_id), "name": name}


def delete_project(project_id: UUID):
    with get_connection() as connection:
        connection.execute("BEGIN IMMEDIATE")
        key = require_project(connection, project_id)
        connection.execute("UPDATE conversations SET project_id = NULL WHERE project_id = ?", (key,))
        connection.execute("DELETE FROM desktop_project_files WHERE project_id = ?", (key,))
        connection.execute("DELETE FROM desktop_documents WHERE project_id = ?", (key,))
        connection.execute("DELETE FROM desktop_projects WHERE id = ?", (key,))


def _context(connection, key: str):
    project = connection.execute("SELECT instructions FROM desktop_projects WHERE id = ?", (key,)).fetchone()
    if project is None:
        raise ProjectNotFound("This project could not be found.")
    files = connection.execute(
        """SELECT id, name, mime, length(data) AS size FROM desktop_project_files
           WHERE project_id = ? ORDER BY rowid""", (key,),
    )
    return {"instructions": project["instructions"], "files": [dict(row) for row in files]}


def get_context(project_id: UUID):
    with get_connection() as connection:
        connection.execute("BEGIN")
        return _context(connection, str(project_id))


def save_instructions(project_id: UUID, instructions: str):
    key = str(project_id)
    with get_connection() as connection:
        connection.execute("UPDATE desktop_projects SET instructions = ? WHERE id = ?", (instructions, key))
        return _context(connection, key)


def _attachment(row):
    return Attachment(name=row["name"], mime=row["mime"], data=base64.b64encode(row["data"]).decode("ascii"))


def get_file(project_id: UUID, file_id: UUID):
    with get_connection() as connection:
        row = connection.execute(
            "SELECT name, mime, data FROM desktop_project_files WHERE project_id = ? AND id = ?",
            (str(project_id), str(file_id)),
        ).fetchone()
        if row is None:
            raise ProjectNotFound("This project file could not be found.")
        return {**_attachment(row).model_dump(), "size": len(row["data"])}


def add_files(project_id: UUID, attachments: list[Attachment]):
    with get_connection() as connection:
        connection.execute("BEGIN IMMEDIATE")
        key = require_project(connection, project_id)
        rows = connection.execute("SELECT name, mime, data FROM desktop_project_files WHERE project_id = ?", (key,))
        existing = [_attachment(row) for row in rows]
        if len(existing) + len(attachments) > 4:
            raise ValueError("A project can contain up to four files.")
        validate_attachments(existing + attachments)
        connection.executemany(
            "INSERT INTO desktop_project_files(id, project_id, name, mime, data) VALUES (?, ?, ?, ?, ?)",
            ((str(uuid4()), key, file.name, file.mime, base64.b64decode(file.data, validate=True))
             for file in attachments),
        )
        return _context(connection, key)


def delete_file(project_id: UUID, file_id: UUID):
    key = str(project_id)
    with get_connection() as connection:
        deleted = connection.execute(
            "DELETE FROM desktop_project_files WHERE project_id = ? AND id = ?", (key, str(file_id)),
        )
        if not deleted.rowcount:
            raise ProjectNotFound("This project file could not be found.")
        return _context(connection, key)


def list_documents(project_id: UUID):
    with get_connection() as connection:
        connection.execute("BEGIN")
        key = require_project(connection, project_id)
        rows = connection.execute(
            """SELECT id, title, updated_at AS updatedAt, version FROM desktop_documents
               WHERE project_id = ? ORDER BY updated_at DESC, rowid DESC""", (key,),
        )
        return [dict(row) for row in rows]


def _document(connection, project_id: UUID, document_id: UUID):
    row = connection.execute(
        """SELECT id, title, content, updated_at AS updatedAt, version FROM desktop_documents
           WHERE project_id = ? AND id = ?""", (str(project_id), str(document_id)),
    ).fetchone()
    if row is None:
        raise ProjectNotFound("This document could not be found in the project.")
    return dict(row)


def get_document(project_id: UUID, document_id: UUID):
    with get_connection() as connection:
        return _document(connection, project_id, document_id)


def create_document(project_id: UUID, title: str, content: str):
    with get_connection() as connection:
        connection.execute("BEGIN IMMEDIATE")
        key = require_project(connection, project_id)
        document_id = uuid4()
        connection.execute(
            "INSERT INTO desktop_documents(id, project_id, title, content, updated_at) VALUES (?, ?, ?, ?, ?)",
            (str(document_id), key, title, content, datetime.now(timezone.utc).isoformat()),
        )
        return _document(connection, project_id, document_id)


def _check_version(connection, project_id: UUID, document_id: UUID, version: int):
    row = connection.execute(
        "SELECT version FROM desktop_documents WHERE project_id = ? AND id = ?",
        (str(project_id), str(document_id)),
    ).fetchone()
    if row is None:
        raise ProjectNotFound("This document could not be found in the project.")
    if row["version"] != version:
        raise DocumentConflict("This document has changed. Reopen it to see the latest version.")


def update_document(project_id: UUID, document_id: UUID, title: str, content: str, version: int):
    with get_connection() as connection:
        connection.execute("BEGIN IMMEDIATE")
        _check_version(connection, project_id, document_id, version)
        connection.execute(
            """UPDATE desktop_documents SET title = ?, content = ?, updated_at = ?, version = version + 1
               WHERE project_id = ? AND id = ?""",
            (title, content, datetime.now(timezone.utc).isoformat(), str(project_id), str(document_id)),
        )
        return _document(connection, project_id, document_id)


def delete_document(project_id: UUID, document_id: UUID, version: int):
    with get_connection() as connection:
        connection.execute("BEGIN IMMEDIATE")
        _check_version(connection, project_id, document_id, version)
        connection.execute(
            "DELETE FROM desktop_documents WHERE project_id = ? AND id = ?", (str(project_id), str(document_id)),
        )
