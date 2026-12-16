import base64
import sqlite3
from uuid import UUID, uuid4

from app.ai.attachments import Attachment, validate_attachments
from app.db.session import get_connection


class ProjectNotFound(Exception):
    pass


class DuplicateProject(Exception):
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
