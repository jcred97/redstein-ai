import sqlite3
from uuid import UUID, uuid4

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
        connection.execute("DELETE FROM desktop_projects WHERE id = ?", (key,))
