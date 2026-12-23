import base64
import hashlib
import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from types import EllipsisType
from typing import Literal
from uuid import UUID, uuid4

from app.ai.attachments import Attachment, validate_attachments
from app.db.session import get_connection

Workspace = Literal["chat", "coding"]


class ProjectNotFound(Exception):
    pass


class DuplicateProject(Exception):
    pass


class ProjectInUse(Exception):
    pass


class DocumentConflict(Exception):
    pass


def require_project(connection, project_id: UUID | None, *, workspace: Workspace) -> str | None:
    if project_id is None:
        return None
    row = connection.execute(
        "SELECT id FROM desktop_projects WHERE id = ? AND workspace = ?", (str(project_id), workspace),
    ).fetchone()
    if row is None:
        raise ProjectNotFound("This project could not be found.")
    return row["id"]


@contextmanager
def _project_transaction(project_id: UUID, workspace: Workspace, *, write: bool = False):
    with get_connection() as connection:
        connection.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        require_project(connection, project_id, workspace=workspace)
        yield connection


def list_projects(*, workspace: Workspace):
    with get_connection() as connection:
        rows = connection.execute(
            """SELECT p.id, p.name, o.pinned, o.section, o.logo FROM desktop_projects p
               LEFT JOIN coding_project_organization o ON p.id = o.project_id AND p.workspace = 'coding'
               WHERE p.workspace = ? ORDER BY p.name_key""", (workspace,),
        )
        projects = []
        for row in rows:
            project = {"id": row["id"], "name": row["name"]}
            if row["pinned"]:
                project["pinned"] = True
            if row["section"]:
                project["section"] = row["section"]
            if row["logo"]:
                project["logo"] = row["logo"]
            projects.append(project)
        return projects


def organize_project(project_id: UUID, *, pinned: bool | None = None, section: str | None = None):
    with _project_transaction(project_id, "coding", write=True) as connection:
        key = str(project_id)
        if pinned is not None:
            connection.execute(
                """INSERT INTO coding_project_organization (project_id, pinned) VALUES (?, ?)
                   ON CONFLICT(project_id) DO UPDATE SET pinned = excluded.pinned""", (key, pinned),
            )
        else:
            connection.execute(
                """INSERT INTO coding_project_organization (project_id, section) VALUES (?, ?)
                   ON CONFLICT(project_id) DO UPDATE SET section = excluded.section""", (key, section),
            )
        row = connection.execute(
            """SELECT p.name, o.pinned, o.section FROM desktop_projects p
               JOIN coding_project_organization o ON p.id = o.project_id WHERE p.id = ?""", (key,),
        ).fetchone()
        return {"id": key, "name": row["name"], "pinned": bool(row["pinned"]), "section": row["section"]}


def archive_project_chats(project_id: UUID):
    with _project_transaction(project_id, "coding", write=True) as connection:
        rows = connection.execute(
            """UPDATE conversations SET archived = 1
               WHERE project_id = ? AND desktop_workspace = 'coding' AND archived = 0
               RETURNING desktop_id""", (str(project_id),),
        )
        return [row["desktop_id"] for row in rows]


def _insert_source_folders(connection, key: str, paths: list[str]):
    connection.executemany(
        "INSERT INTO desktop_repositories (project_id, position, path) VALUES (?, ?, ?)",
        [(key, index, path) for index, path in enumerate(paths)],
    )


def save_project(
    name: str, project_id: UUID | None = None, *, workspace: Workspace,
    logo: str | None = None, paths: list[str] | None = None,
):
    if (logo is not None or paths is not None) and (workspace != "coding" or project_id is not None):
        raise ValueError("Only new Coding projects can set a logo or source folders here.")
    try:
        with get_connection() as connection:
            if project_id is None:
                project_id = uuid4()
                connection.execute(
                    "INSERT INTO desktop_projects (id, name, name_key, workspace) VALUES (?, ?, ?, ?)",
                    (str(project_id), name, name.casefold(), workspace),
                )
                if logo is not None:
                    connection.execute(
                        "INSERT INTO coding_project_organization (project_id, logo) VALUES (?, ?)",
                        (str(project_id), logo),
                    )
                if paths:
                    _insert_source_folders(connection, str(project_id), paths)
            else:
                updated = connection.execute(
                    "UPDATE desktop_projects SET name = ?, name_key = ? WHERE id = ? AND workspace = ?",
                    (name, name.casefold(), str(project_id), workspace),
                )
                if not updated.rowcount:
                    raise ProjectNotFound("This project could not be found.")
    except sqlite3.IntegrityError:
        raise DuplicateProject("A project with that name already exists.") from None
    project = {"id": str(project_id), "name": name}
    if logo is not None:
        project["logo"] = logo
    return project


def delete_project(project_id: UUID, *, workspace: Workspace):
    with _project_transaction(project_id, workspace, write=True) as connection:
        key = str(project_id)
        if workspace == "coding":
            if connection.execute(
                "SELECT 1 FROM conversations WHERE project_id = ? AND desktop_workspace = ? LIMIT 1",
                (key, workspace),
            ).fetchone():
                raise ProjectInUse("Move or delete all chats, including archived chats, before deleting this project.")
        else:
            connection.execute(
                "UPDATE conversations SET project_id = NULL WHERE project_id = ? AND desktop_workspace = ?",
                (key, workspace),
            )
        connection.execute("DELETE FROM desktop_project_files WHERE project_id = ?", (key,))
        connection.execute("DELETE FROM desktop_documents WHERE project_id = ?", (key,))
        connection.execute("DELETE FROM coding_repository_trust WHERE project_id = ?", (key,))
        connection.execute("DELETE FROM desktop_repositories WHERE project_id = ?", (key,))
        connection.execute("DELETE FROM coding_project_organization WHERE project_id = ?", (key,))
        connection.execute("DELETE FROM desktop_projects WHERE id = ?", (key,))


def _repository_settings(connection, key: str):
    project = connection.execute(
        """SELECT p.name, o.logo FROM desktop_projects p
           LEFT JOIN coding_project_organization o ON p.id = o.project_id WHERE p.id = ?""", (key,),
    ).fetchone()
    rows = connection.execute(
        "SELECT path FROM desktop_repositories WHERE project_id = ? ORDER BY position", (key,),
    )
    settings = {"id": key, "name": project["name"], "paths": [row["path"] for row in rows]}
    if project["logo"]:
        settings["logo"] = project["logo"]
    return settings


def get_repository(project_id: UUID):
    with _project_transaction(project_id, "coding") as connection:
        return _repository_settings(connection, str(project_id))


def _api_identity(connection):
    row = connection.execute(
        "SELECT encrypted_key, key_suffix FROM provider_credentials WHERE provider = 'openai'"
    ).fetchone()
    if not row or not row["encrypted_key"] or len(row["key_suffix"]) != 4:
        raise ValueError("Connect OpenAI in Settings first.")
    return {
        "accountKey": hashlib.sha256(row["encrypted_key"]).hexdigest(),
        "label": "API key ending " + row["key_suffix"],
    }


def repository_api_identity(project_id: UUID):
    with _project_transaction(project_id, "coding") as connection:
        return _api_identity(connection)


def get_repository_trust(project_id: UUID):
    with _project_transaction(project_id, "coding") as connection:
        row = connection.execute(
            "SELECT permission FROM coding_repository_trust WHERE project_id = ?", (str(project_id),)
        ).fetchone()
        permission = json.loads(row["permission"]) if row else None
        if permission and permission.get("connection") in ("chatgpt", "openai-api"):
            return permission
        return None


def set_repository_trust(project_id: UUID, permission: dict | None):
    with _project_transaction(project_id, "coding", write=True) as connection:
        key = str(project_id)
        if permission is None:
            connection.execute("DELETE FROM coding_repository_trust WHERE project_id = ?", (key,))
            return
        saved = _repository_settings(connection, key)
        if not set(permission["sources"]).issubset(saved["paths"]):
            raise ValueError("Choose saved source folders.")
        if permission["connection"] == "openai-api":
            if permission["accountKey"] != _api_identity(connection)["accountKey"]:
                raise ValueError("The OpenAI connection changed. Review permissions again.")
        connection.execute(
            """INSERT INTO coding_repository_trust (project_id, permission) VALUES (?, ?)
               ON CONFLICT(project_id) DO UPDATE SET permission = excluded.permission""",
            (key, json.dumps(permission)),
        )


def set_repository(project_id: UUID, name: str, paths: list[str], *, logo: str | None | EllipsisType = ...):
    with _project_transaction(project_id, "coding", write=True) as connection:
        key = str(project_id)
        try:
            connection.execute(
                "UPDATE desktop_projects SET name = ?, name_key = ? WHERE id = ?",
                (name, name.casefold(), key),
            )
        except sqlite3.IntegrityError:
            raise DuplicateProject("A project with that name already exists.") from None
        if paths != _repository_settings(connection, key)["paths"]:
            connection.execute("DELETE FROM coding_repository_trust WHERE project_id = ?", (key,))
            connection.execute("DELETE FROM desktop_repositories WHERE project_id = ?", (key,))
            _insert_source_folders(connection, key, paths)
        if logo is not ...:
            connection.execute(
                """INSERT INTO coding_project_organization (project_id, logo) VALUES (?, ?)
                   ON CONFLICT(project_id) DO UPDATE SET logo = excluded.logo""", (key, logo),
            )
        return _repository_settings(connection, key)


def _context(connection, key: str):
    project = connection.execute("SELECT instructions FROM desktop_projects WHERE id = ?", (key,)).fetchone()
    if project is None:
        raise ProjectNotFound("This project could not be found.")
    files = connection.execute(
        """SELECT id, name, mime, length(data) AS size FROM desktop_project_files
           WHERE project_id = ? ORDER BY rowid""", (key,),
    )
    return {"instructions": project["instructions"], "files": [dict(row) for row in files]}


def get_context(project_id: UUID, *, workspace: Workspace):
    with _project_transaction(project_id, workspace) as connection:
        return _context(connection, str(project_id))


def save_instructions(project_id: UUID, instructions: str, *, workspace: Workspace):
    with _project_transaction(project_id, workspace, write=True) as connection:
        key = str(project_id)
        connection.execute("UPDATE desktop_projects SET instructions = ? WHERE id = ?", (instructions, key))
        return _context(connection, key)


def _attachment(row):
    return Attachment(name=row["name"], mime=row["mime"], data=base64.b64encode(row["data"]).decode("ascii"))


def get_file(project_id: UUID, file_id: UUID, *, workspace: Workspace):
    with _project_transaction(project_id, workspace) as connection:
        row = connection.execute(
            "SELECT name, mime, data FROM desktop_project_files WHERE project_id = ? AND id = ?",
            (str(project_id), str(file_id)),
        ).fetchone()
        if row is None:
            raise ProjectNotFound("This project file could not be found.")
        return {**_attachment(row).model_dump(), "size": len(row["data"])}


def add_files(project_id: UUID, attachments: list[Attachment], *, workspace: Workspace):
    with _project_transaction(project_id, workspace, write=True) as connection:
        key = str(project_id)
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


def delete_file(project_id: UUID, file_id: UUID, *, workspace: Workspace):
    with _project_transaction(project_id, workspace, write=True) as connection:
        key = str(project_id)
        deleted = connection.execute(
            "DELETE FROM desktop_project_files WHERE project_id = ? AND id = ?", (key, str(file_id)),
        )
        if not deleted.rowcount:
            raise ProjectNotFound("This project file could not be found.")
        return _context(connection, key)


def list_documents(project_id: UUID, *, workspace: Workspace):
    with _project_transaction(project_id, workspace) as connection:
        key = str(project_id)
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


def get_document(project_id: UUID, document_id: UUID, *, workspace: Workspace):
    with _project_transaction(project_id, workspace) as connection:
        return _document(connection, project_id, document_id)


def create_document(project_id: UUID, title: str, content: str, *, workspace: Workspace):
    with _project_transaction(project_id, workspace, write=True) as connection:
        key = str(project_id)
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


def update_document(
    project_id: UUID, document_id: UUID, title: str, content: str, version: int, *, workspace: Workspace,
):
    with _project_transaction(project_id, workspace, write=True) as connection:
        _check_version(connection, project_id, document_id, version)
        connection.execute(
            """UPDATE desktop_documents SET title = ?, content = ?, updated_at = ?, version = version + 1
               WHERE project_id = ? AND id = ?""",
            (title, content, datetime.now(timezone.utc).isoformat(), str(project_id), str(document_id)),
        )
        return _document(connection, project_id, document_id)


def delete_document(project_id: UUID, document_id: UUID, version: int, *, workspace: Workspace):
    with _project_transaction(project_id, workspace, write=True) as connection:
        _check_version(connection, project_id, document_id, version)
        connection.execute(
            "DELETE FROM desktop_documents WHERE project_id = ? AND id = ?", (str(project_id), str(document_id)),
        )
