import base64
import json
import sqlite3
import unittest
from contextlib import closing
from unittest.mock import patch
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import desktop_chats, desktop_projects
from app.db import conversation_repository, project_repository, session
from migration_fixture import remove_desktop_routing


class DesktopProjectTests(unittest.TestCase):
    def setUp(self):
        db = self.enterContext(closing(sqlite3.connect(":memory:", check_same_thread=False)))
        self.db = db
        db.row_factory = sqlite3.Row
        for module in (session, conversation_repository, project_repository):
            self.enterContext(patch.object(module, "get_connection", return_value=db))
        session.init_db()
        app = FastAPI()
        app.include_router(desktop_chats.router)
        app.include_router(desktop_projects.router)
        self.client = self.enterContext(TestClient(app))
        self.projects = "/api/desktop/projects"
        self.chats = "/api/desktop/chats"
        self.chat = f"{self.chats}/{uuid4()}"
        self.turn = f"{self.chat}/turns/{uuid4()}"
        self.message = {"question": "Plan", "reply": "Day one", "model": "gpt-6-luna"}

    def create(self, name):
        response = self.client.post(self.projects, json={"name": name})
        self.assertEqual(response.status_code, 200)
        return response.json()["id"]

    def repository_fixture(self):
        body = {"name": "Demo", "paths": [r"C:\Demo", r"D:\App"]}
        project = self.client.post(self.projects + "?workspace=coding", json=body).json()
        base = f"{self.projects}/{project['id']}/repository"
        trust = {"connection": "chatgpt", "sources": body["paths"][:1], "folders": ["1:2:3"],
                 "accountKey": str(uuid4())}
        return base, body, trust

    def test_trust_survives_restart_and_rename_but_not_revocation_folder_change_or_delete(self):
        base, body, trust = self.repository_fixture()
        scope = "?workspace=coding"
        url = base + "/trust" + scope
        self.assertEqual(self.client.get(url).json(), {"trust": None})
        self.assertEqual(self.client.put(url, json=trust).json(), {"trust": trust})
        session.init_db()
        self.client.put(base + scope, json={**body, "name": "New"})
        self.assertEqual(self.client.get(url).json(), {"trust": trust})
        self.assertEqual(self.client.delete(url).json(), {"trust": None})
        self.assertEqual(self.client.get(url).json(), {"trust": None})
        cloud = {**trust, "connection": "chatgpt", "accountKey": str(uuid4())}
        self.assertEqual(self.client.put(url, json=cloud).json(), {"trust": cloud})
        self.client.put(base + scope, json={**body, "paths": trust["sources"]})
        self.assertEqual(self.client.get(url).json(), {"trust": None})
        self.assertEqual(self.client.put(url, json=trust).status_code, 200)
        self.assertEqual(self.client.delete(base.removesuffix("/repository") + scope).status_code, 200)
        self.assertIsNone(self.db.execute("SELECT * FROM coding_repository_trust").fetchone())

    def test_trust_requires_a_coding_project_saved_sources_and_matching_account_type(self):
        base, _, trust = self.repository_fixture()
        url = base + "/trust?workspace=coding"
        chat = f"{self.projects}/{self.create('Plan')}/repository/trust?workspace=coding"
        self.assertEqual(self.client.get(chat).status_code, 404)
        self.assertEqual(self.client.put(chat, json=trust).status_code, 404)
        self.assertEqual(self.client.delete(chat).status_code, 404)
        self.assertEqual(self.client.get(base + "/trust?workspace=chat").status_code, 422)
        self.assertEqual(self.client.put(url, json={**trust, "sources": [r"C:\Other"]}).status_code, 409)
        for invalid in [
            {"folders": []}, {"sources": []}, {"folders": ["invalid"]}, {"accountKey": None},
            {"connection": "ollama"}, {"connection": "openai-api"}, {"write": True},
            {"sources": [r"C:\Demo\..\Other"]},
        ]:
            self.assertEqual(self.client.put(url, json={**trust, **invalid}).status_code, 422)
        self.assertEqual(self.client.get(url).json(), {"trust": None})

    def test_saved_legacy_local_trust_is_inactive(self):
        base, _, trust = self.repository_fixture()
        project_id = base.split("/")[-2]
        old = {**trust, "connection": "ollama", "accountKey": None}
        with self.db:
            self.db.execute("INSERT INTO coding_repository_trust(project_id, permission) VALUES (?, ?)",
                            (project_id, json.dumps(old)))
        url = base + "/trust?workspace=coding"
        self.assertEqual(self.client.get(url).json(), {"trust": None})
        self.assertEqual(self.client.put(url, json=old).status_code, 422)
        saved = self.db.execute("SELECT permission FROM coding_repository_trust").fetchone()
        self.assertEqual(json.loads(saved["permission"]), old)

    def test_api_trust_matches_the_saved_credential_even_with_identical_suffixes(self):
        base, _, trust = self.repository_fixture()
        identity = base + "/api-identity?workspace=coding"
        url = base + "/trust?workspace=coding"
        self.assertEqual(self.client.get(identity).status_code, 409)
        with self.db:
            self.db.execute(
                "INSERT INTO provider_credentials (provider, encrypted_key, key_suffix) VALUES ('openai', ?, '1234')",
                (b"synthetic-encrypted-value",),
            )
        response = self.client.get(identity)
        self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertEqual(response.json()["label"], "API key ending 1234")
        self.assertNotIn("synthetic", response.text)
        permission = {**trust, "connection": "openai-api", "accountKey": response.json()["accountKey"]}
        self.assertEqual(self.client.put(url, json=permission).json(), {"trust": permission})
        with self.db:
            self.db.execute("UPDATE provider_credentials SET encrypted_key = ?", (b"another-value",))
        self.assertNotEqual(response.json()["accountKey"], self.client.get(identity).json()["accountKey"])
        self.assertEqual(self.client.put(url, json=permission).status_code, 409)

    def test_project_names_and_chat_membership_are_scoped_to_workspace(self):
        chat = self.create("Plan")
        coding = self.projects + "?workspace=coding"
        project = self.client.post(coding, json={"name": "Plan"}).json()
        self.assertNotEqual(project["id"], chat)
        self.assertEqual(self.client.post(coding, json={"name": "PLAN"}).status_code, 409)
        self.assertEqual(self.client.get(coding).json()["projects"], [project])
        for suffix in ("", "?workspace=chat"):
            self.assertEqual(self.client.get(self.projects + suffix).json()["projects"], [{"id": chat, "name": "Plan"}])
        invalid = self.projects + "?workspace=unknown"
        self.assertEqual(self.client.get(invalid).status_code, 422)
        self.assertEqual(self.client.post(invalid, json={"name": "Invalid"}).status_code, 422)

        foreign = {"projectId": project["id"]}
        self.assertEqual(self.client.put(self.turn, json={**self.message, **foreign}).status_code, 404)
        self.assertEqual(self.client.get(self.chats).json()["chats"], [])
        self.client.put(self.turn, json={**self.message, "projectId": chat})
        self.assertEqual(self.client.patch(self.chat, json=foreign).status_code, 404)
        self.assertEqual(self.client.get(self.chats).json()["chats"][0]["projectId"], chat)

    def test_coding_project_organization_survives_rename_and_clears_on_removal(self):
        scope = "?workspace=coding"
        project = self.client.post(self.projects + scope, json={"name": "Work"}).json()
        base = f"{self.projects}/{project['id']}"
        url = base + "/organization" + scope
        result = self.client.patch(url, json={"pinned": True})
        self.assertEqual(result.json(), {**project, "pinned": True, "section": None})
        result = self.client.patch(url, json={"section": "  Clients  "})
        self.assertEqual(result.json(), {**project, "pinned": True, "section": "Clients"})
        self.client.put(base + "/repository" + scope, json={"name": "New", "paths": []})
        session.init_db()
        project["name"] = "New"
        self.assertEqual(self.client.get(self.projects + scope).json()["projects"],
                         [{**project, "pinned": True, "section": "Clients"}])
        result = self.client.patch(url, json={"pinned": False})
        self.assertEqual(result.json(), {**project, "pinned": False, "section": "Clients"})
        self.client.patch(url, json={"section": None})
        self.assertEqual(self.client.get(self.projects + scope).json()["projects"], [project])
        self.client.patch(url, json={"pinned": True})
        self.assertEqual(self.client.delete(base + scope).status_code, 200)
        self.assertIsNone(self.db.execute("SELECT * FROM coding_project_organization").fetchone())

    def test_coding_project_creation_saves_optional_logo(self):
        scope = "?workspace=coding"
        projects = []
        for name, logo in (("Default", "icon:folder:gray"), ("Launch", "emoji:rocket"), ("Web", "icon:globe:red")):
            body = {"name": name, "logo": logo}
            project = self.client.post(self.projects + scope, json=body).json()
            self.assertEqual(project, {"id": project["id"], **body})
            projects.append(project)
            url = f"{self.projects}/{project['id']}/repository{scope}"
            self.assertEqual(self.client.get(url).json(), {**project, "paths": []})
        self.assertEqual(self.client.get(self.projects + scope).json()["projects"], projects)

    def test_coding_project_creation_keeps_ordered_folders_private_to_settings(self):
        scope = "?workspace=coding"
        summary = {"name": "Work", "logo": "icon:folder:gray"}
        paths = [r"D:\Work", r"C:\Shared"]
        response = self.client.post(self.projects + scope, json={**summary, "paths": paths})
        self.assertEqual(response.status_code, 200)
        project = {"id": response.json()["id"], **summary}
        self.assertEqual(response.json(), project)
        session.init_db()
        self.assertEqual(self.client.get(self.projects + scope).json()["projects"], [project])
        url = f"{self.projects}/{project['id']}/repository{scope}"
        self.assertEqual(self.client.get(url).json(), {**project, "paths": paths})

    def test_create_rejects_invalid_duplicate_and_non_coding_folders(self):
        coding = self.projects + "?workspace=coding"
        for paths in (None, ["relative"], [r"C:\Work", r"c:\work"]):
            result = self.client.post(coding, json={"name": "Work", "paths": paths})
            self.assertEqual(result.status_code, 422)
        for paths in ([], [r"C:\Work"]):
            result = self.client.post(self.projects, json={"name": "Work", "paths": paths})
            self.assertEqual(result.status_code, 422)
        self.assertEqual(self.client.get(coding).json()["projects"], [])
        self.assertEqual(self.client.get(self.projects).json()["projects"], [])

    def test_folder_write_failure_rolls_back_new_project_and_logo(self):
        with patch.object(project_repository, "_insert_source_folders", side_effect=sqlite3.OperationalError):
            with self.assertRaises(sqlite3.OperationalError):
                project_repository.save_project("Work", workspace="coding", logo="emoji:rocket", paths=[r"C:\Work"])
        self.assertEqual(project_repository.list_projects(workspace="coding"), [])
        self.assertIsNone(self.db.execute("SELECT * FROM coding_project_organization").fetchone())

    def test_invalid_or_non_coding_logo_cannot_create_project(self):
        coding = self.projects + "?workspace=coding"
        for url, logo in ((self.projects, "emoji:rocket"), (coding, "icon:folder:black"), (coding, "emoji:../file")):
            result = self.client.post(url, json={"name": "Work", "logo": logo})
            self.assertEqual(result.status_code, 422)
            self.assertEqual(self.client.get(url).json()["projects"], [])

    def test_project_logo_migrates_preserves_and_clears_with_settings(self):
        scope = "?workspace=coding"
        project = self.client.post(self.projects + scope, json={"name": "Work"}).json()
        base = f"{self.projects}/{project['id']}"
        url = base + "/repository" + scope
        self.client.patch(base + "/organization" + scope, json={"pinned": True})
        self.client.patch(base + "/organization" + scope, json={"section": "Clients"})
        self.db.execute("ALTER TABLE coding_project_organization DROP COLUMN logo")
        session.init_db()
        listed = {**project, "pinned": True, "section": "Clients"}
        body = {"name": "Work", "paths": [r"C:\Work"]}
        for logo in ("icon:globe:red", "emoji:rocket"):
            saved = {**project, **body, "logo": logo}
            self.assertEqual(self.client.put(url, json={**body, "logo": logo}).json(), saved)
            session.init_db()
            self.assertEqual(self.client.put(url, json=body).json(), saved)
            self.assertEqual(self.client.get(url).json(), saved)
            self.assertEqual(self.client.get(self.projects + scope).json()["projects"], [{**listed, "logo": logo}])
        for invalid in ("icon:globe:black", "emoji:" + "a" * 33, "emoji:../file", "", 1):
            result = self.client.put(url, json={"name": "Changed", "paths": [], "logo": invalid})
            self.assertEqual(result.status_code, 422)
        self.assertEqual(self.client.get(url).json(), saved)
        self.assertEqual(self.client.put(url, json={**body, "logo": None}).json(), {**project, **body})
        self.assertEqual(self.client.get(self.projects + scope).json()["projects"], [listed])

    def test_coding_menu_requires_owner_scope_and_one_valid_change(self):
        for key in (self.create("Ask"), uuid4()):
            base = f"{self.projects}/{key}"
            for suffix, status in (("", 422), ("?workspace=chat", 422), ("?workspace=coding", 404)):
                change = self.client.patch(base + "/organization" + suffix, json={"pinned": True})
                self.assertEqual(change.status_code, status)
                self.assertEqual(self.client.post(base + "/archive-chats" + suffix).status_code, status)
        project = self.client.post(self.projects + "?workspace=coding", json={"name": "Work"}).json()
        url = f"{self.projects}/{project['id']}/organization?workspace=coding"
        for body in ({}, {"pinned": 1}, {"pinned": None}, {"section": " "}, {"section": "s" * 81},
                     {"section": 1}, {"section": "Apps", "pinned": True}, {"pinned": True, "other": 1}):
            with self.subTest(body=body):
                self.assertEqual(self.client.patch(url, json=body).status_code, 422)

    def test_archive_only_unarchived_coding_chats_in_selected_project(self):
        coding = self.projects + "?workspace=coding"
        project = self.client.post(coding, json={"name": "Work"}).json()["id"]
        other = self.client.post(coding, json={"name": "Other"}).json()["id"]
        ask = self.create("Work")
        ids = [str(uuid4()) for _ in range(5)]
        with self.db:
            self.db.executemany(
                """INSERT INTO conversations(title, desktop_id, desktop_workspace, project_id, archived)
                   VALUES ('Task', ?, ?, ?, ?)""",
                [(ids[0], "coding", project, 0), (ids[1], "coding", project, 0),
                 (ids[2], "coding", project, 1), (ids[3], "coding", other, 0), (ids[4], "chat", ask, 0)],
            )
        url = f"{self.projects}/{project}/archive-chats?workspace=coding"
        self.assertCountEqual(self.client.post(url).json()["archivedIds"], ids[:2])
        self.assertEqual(self.client.post(url).json(), {"archivedIds": []})
        active = self.db.execute("SELECT desktop_id FROM conversations WHERE archived = 0")
        self.assertCountEqual([row["desktop_id"] for row in active], ids[3:])
        self.assertEqual(self.client.delete(f"{self.projects}/{project}?workspace=coding").status_code, 409)

    def test_repository_selection_stays_private_to_one_coding_project(self):
        scope = "?workspace=coding"
        project = self.client.post(self.projects + scope, json={"name": "Work"}).json()
        base = f"{self.projects}/{project['id']}"
        url = base + "/repository" + scope
        self.assertEqual(self.client.get(url).json(), {**project, "paths": []})
        paths = [r"C:\Projects\Work", r"D:\New projects\日本語"]
        project["name"] = "Renamed"
        result = self.client.put(url, json={"name": " Renamed ", "paths": paths})
        self.assertEqual(result.json(), {**project, "paths": paths})
        session.init_db()
        self.assertEqual(self.client.get(self.projects + scope).json(), {"projects": [project]})
        self.assertEqual(self.client.get(base + "/context" + scope).json(), {"instructions": "", "files": []})
        response = self.client.get(url)
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        self.assertEqual(response.json(), {**project, "paths": paths})
        other = self.client.post(self.projects + scope, json={"name": "Work"}).json()
        other_url = f"{self.projects}/{other['id']}/repository{scope}"
        self.assertEqual(self.client.get(other_url).json(), {**other, "paths": []})
        conflict = self.client.put(url, json={"name": "WORK", "paths": []})
        self.assertEqual(conflict.status_code, 409)
        self.assertEqual(self.client.get(url).json(), {**project, "paths": paths})
        for selection in (paths[::-1], paths[1:], [], paths):
            body = {"name": project["name"], "paths": selection}
            self.assertEqual(self.client.put(url, json=body).status_code, 200)
            self.assertEqual(self.client.get(url).json(), {**project, "paths": selection})
        self.assertEqual(self.client.delete(base + scope).status_code, 200)
        self.assertIsNone(self.db.execute("SELECT * FROM desktop_repositories").fetchone())
        self.assertEqual(self.client.get(url).status_code, 404)

    def test_single_repository_migrates_to_primary_once(self):
        project = self.client.post(self.projects + "?workspace=coding", json={"name": "Local"}).json()
        url = f"{self.projects}/{project['id']}/repository?workspace=coding"
        with self.db:
            self.db.execute("DROP TABLE desktop_repositories")
            self.db.execute("CREATE TABLE desktop_repositories (project_id TEXT PRIMARY KEY, path TEXT NOT NULL)")
            self.db.execute("INSERT INTO desktop_repositories VALUES (?, ?)", (project["id"], r"D:\Work"))
        session.init_db()
        self.assertEqual(self.client.get(url).json(), {**project, "paths": [r"D:\Work"]})
        body = {"name": "Local", "paths": [r"D:\Work", r"C:\Library"]}
        self.assertEqual(self.client.put(url, json=body).status_code, 200)
        session.init_db()
        self.assertEqual(self.client.get(url).json(), {**project, **body})

    def test_repository_selection_requires_explicit_coding_scope_and_owner(self):
        body = {"name": "Local", "paths": [r"C:\Work"]}
        for project_id in (self.create("Chat"), uuid4()):
            url = f"{self.projects}/{project_id}/repository"
            for suffix, status in (("", 422), ("?workspace=chat", 422), ("?workspace=coding", 404)):
                self.assertEqual(self.client.get(url + suffix).status_code, status)
                self.assertEqual(self.client.put(url + suffix, json=body).status_code, status)

    def test_invalid_repository_requests_preserve_the_selected_folder(self):
        project = self.client.post(self.projects + "?workspace=coding", json={"name": "Local"}).json()
        url = f"{self.projects}/{project['id']}/repository?workspace=coding"
        selected = {"name": "Local", "paths": [r"C:\Work"]}
        self.assertEqual(self.client.put(url, json=selected).status_code, 200)
        for path in (
            "", "C:\\", r"C:relative", r"\\server\share", r"\\?\C:\Work", r"C:\..\outside",
            r"C:\.\child", r"C:\double\\slash", "C:/folder", r"C:\NUL.txt", r"C:\COM1",
            r"C:\file:stream", "C:\\bad\x00name", "C:\\trailing ", "C:\\trailing.", 123,
        ):
            with self.subTest(path=path):
                self.assertEqual(self.client.put(url, json={"name": "New", "paths": [path]}).status_code, 422)
        for body in (
            {}, {**selected, "files": []}, {"name": "New"}, {"paths": []},
            {"name": " ", "paths": []}, {"name": "New", "paths": None},
            {"name": "New", "paths": [r"C:\Project", r"c:\PROJECT"]},
        ):
            self.assertEqual(self.client.put(url, json=body).status_code, 422)
        self.assertEqual(self.client.get(url).json(), {**project, **selected})

    def test_chat_project_changes_cannot_reassign_a_coding_conversation(self):
        chat_project = self.create("Chat")
        coding = self.client.post(self.projects + "?workspace=coding", json={"name": "Code"}).json()
        chat_id = str(uuid4())
        with self.db:
            self.db.execute(
                """INSERT INTO conversations(title, desktop_id, desktop_workspace, project_id)
                   VALUES ('Task', ?, 'coding', ?)""", (chat_id, coding["id"]),
            )
        for destination in (chat_project, None):
            result = self.client.patch(f"{self.chats}/{chat_id}", json={"projectId": destination})
            self.assertEqual(result.status_code, 404)
        row = self.db.execute("SELECT project_id FROM conversations WHERE desktop_id = ?", (chat_id,)).fetchone()
        self.assertEqual(row["project_id"], coding["id"])

    def test_project_contents_require_the_owning_workspace(self):
        upload = {"attachments": [{"name": "plan.txt", "mime": "text/plain", "data": "YWJj"}]}
        draft = {"title": "Plan", "content": "Private"}
        for owner, other in (("chat", "coding"), ("coding", "chat")):
            scope = {"workspace": owner}
            project = self.client.post(self.projects, params=scope, json={"name": "Plans"}).json()
            url = f"{self.projects}/{project['id']}"
            context, documents = url + "/context", url + "/documents"
            files = context + "/files"
            self.client.patch(context, params=scope, json={"instructions": "Private"})
            saved = self.client.post(files, params=scope, json=upload).json()
            self.assertEqual(saved["instructions"], "Private")
            file = f"{files}/{saved['files'][0]['id']}"
            doc = self.client.post(documents, params=scope, json=draft).json()
            path = f"{documents}/{doc['id']}"
            foreign = {"workspace": other}
            for method, target, body in (
                ("PATCH", url, {"name": "Changed"}),
                ("GET", context, None), ("PATCH", context, {"instructions": "Changed"}),
                ("POST", files, upload), ("GET", file, None), ("DELETE", file, None),
                ("GET", documents, None), ("POST", documents, draft), ("GET", path, None),
                ("DELETE", url, None),
            ):
                with self.subTest(owner=owner, method=method, target=target, body=body):
                    response = self.client.request(method, target, params=foreign, json=body)
                    self.assertEqual(response.status_code, 404)
            for version in (1, 2):
                changes = {**draft, "version": version}
                self.assertEqual(self.client.patch(path, params=foreign, json=changes).status_code, 404)
                self.assertEqual(self.client.delete(path, params={**foreign, "version": version}).status_code, 404)

            self.assertEqual(self.client.get(self.projects, params=scope).json()["projects"], [project])
            self.assertEqual(self.client.get(context, params=scope).json(), saved)
            self.assertEqual(self.client.get(file, params=scope).json()["data"], "YWJj")
            self.assertEqual(self.client.get(path, params=scope).json(), doc)
            self.assertEqual(len(self.client.get(documents, params=scope).json()["documents"]), 1)
            self.assertEqual(self.client.patch(url, params=scope, json={"name": "New"}).json()["name"], "New")
            self.assertEqual(self.client.delete(file, params=scope).json()["files"], [])
            updated = self.client.patch(path, params=scope, json={**draft, "version": 1})
            self.assertEqual(updated.json()["version"], 2)
            self.assertEqual(self.client.delete(path, params={**scope, "version": 2}).status_code, 200)
            self.assertEqual(self.client.delete(url, params=scope).status_code, 200)

    def test_migrate_existing_project_then_save_and_clear_instructions(self):
        project = self.create("Existing")
        self.client.put(self.turn, json={**self.message, "projectId": project})
        with self.db:
            remove_desktop_routing(self.db)
            self.db.execute("ALTER TABLE messages DROP COLUMN desktop_context_checked")
            self.db.execute("DROP TABLE desktop_documents")
            self.db.execute("DROP TABLE desktop_project_files")
            self.db.execute("ALTER TABLE desktop_projects DROP COLUMN instructions")
            self.db.execute("PRAGMA user_version = 5")
        session.init_db()
        url = f"{self.projects}/{project}/context"
        empty = {"instructions": "", "files": []}
        self.assertEqual(self.client.get(url).json(), empty)
        self.assertEqual(self.client.get(self.chats).json()["chats"][0]["projectId"], project)
        body = {"instructions": "Use pesos.\nShow totals."}
        saved = self.client.patch(url, json={"instructions": "  " + body["instructions"] + "  "})
        self.assertEqual(saved.json(), {**body, "files": []})
        for invalid in [None, 5, "x" * 4001]:
            self.assertEqual(self.client.patch(url, json={"instructions": invalid}).status_code, 422)
        session.init_db()
        self.assertEqual(self.client.get(url).json(), saved.json())
        self.assertEqual(self.client.patch(url, json={"instructions": " "}).json(), empty)
        self.assertEqual(self.client.patch(f"{self.projects}/{uuid4()}/context", json=body).status_code, 404)

    def test_project_files_are_local_scoped_and_removed_without_deleting_turn_attachments(self):
        project = self.create("First")
        second = self.create("Second")
        context = f"{self.projects}/{project}/context"
        files = context + "/files"
        other = f"{self.projects}/{second}/context/files"
        note = {"name": "plan.txt", "mime": "text/plain", "data": "YWJj"}
        self.client.put(self.turn, json={**self.message, "projectId": project, "attachments": [note]})
        self.client.patch(context, json={"instructions": "Keep it brief."})
        result = self.client.post(files, json={"attachments": [note, note]}).json()
        first, last = result["files"]
        self.assertNotEqual(first["id"], last["id"])
        self.assertEqual(first, {"id": first["id"], "name": "plan.txt", "mime": "text/plain", "size": 3})
        session.init_db()
        self.assertEqual(self.client.get(context).json(), result)
        preview = self.client.get(f"{files}/{first['id']}")
        self.assertEqual(preview.headers["cache-control"], "no-store")
        self.assertEqual(preview.json(), {**note, "size": 3})
        for method in (self.client.get, self.client.delete):
            self.assertEqual(method(f"{other}/{first['id']}").status_code, 404)
        self.assertEqual(self.client.delete(f"{files}/{first['id']}").json(),
                         {"instructions": "Keep it brief.", "files": [last]})
        self.assertEqual(self.client.get(f"{files}/{first['id']}").status_code, 404)
        self.client.delete(f"{self.projects}/{project}")
        self.assertEqual(self.client.get(context).status_code, 404)
        self.assertEqual(self.client.get(f"{files}/{last['id']}").status_code, 404)
        self.assertEqual(self.client.post(files, json={"attachments": [note]}).status_code, 404)
        self.assertEqual(self.client.get(self.chat).json()["exchanges"][0]["attachments"][0]["size"], 3)

    def test_project_file_limits_include_previous_uploads_and_failed_batches_are_atomic(self):
        url = f"{self.projects}/{self.create('Limits')}/context"
        files = url + "/files"
        note = {"name": "plan.txt", "mime": "text/plain", "data": "YWJj"}
        existing = self.client.post(files, json={"attachments": [note]}).json()
        self.assertEqual(self.client.post(files, json={"attachments": []}).status_code, 422)
        for batch in ([note] * 4, [note, {**note, "name": "../bad.txt"}],
                      [{**note, "data": base64.b64encode(b"x" * 99998).decode()}]):
            self.assertEqual(self.client.post(files, json={"attachments": batch}).status_code, 400)
        with patch("app.ai.attachments.MAX_BYTES", 5):
            self.assertEqual(self.client.post(files, json={"attachments": [note]}).status_code, 400)
        self.assertEqual(self.client.get(url).json(), existing)
        self.assertEqual(len(self.client.post(files, json={"attachments": [note] * 3}).json()["files"]), 4)

    def test_migrate_project_and_reopen_documents_in_update_order(self):
        project = self.create("Trip")
        context = f"{self.projects}/{project}/context"
        instructions = {"instructions": "Use pesos."}
        self.client.patch(context, json=instructions)
        with self.db:
            remove_desktop_routing(self.db)
            self.db.execute("ALTER TABLE messages DROP COLUMN desktop_context_checked")
            self.db.execute("DROP TABLE desktop_documents")
            self.db.execute("PRAGMA user_version = 6")
        session.init_db()
        self.assertEqual(self.client.get(context).json()["instructions"], instructions["instructions"])
        url = f"{self.projects}/{project}/documents"
        self.assertEqual(self.client.get(url).json(), {"documents": []})
        body = {"title": "  Itinerary  ", "content": "  # Cebu 🌊\n\n  "}
        first = self.client.post(url, json=body).json()
        self.assertEqual(first["version"], 1)
        self.assertEqual(first["title"], "Itinerary")
        self.assertEqual(first["content"], body["content"])
        second = self.client.post(url, json={"title": "Ideas", "content": ""}).json()
        destination = f"{url}/{first['id']}"
        changes = {"title": "Plans", "content": "  New draft\n", "version": 1}
        saved = self.client.patch(destination, json=changes).json()
        self.assertEqual(saved["version"], 2)
        self.assertEqual(saved["id"], first["id"])
        self.assertEqual(saved["title"], changes["title"])
        self.assertEqual(saved["content"], changes["content"])
        session.init_db()
        self.assertEqual(self.client.get(destination).json(), saved)
        listing = self.client.get(url)
        self.assertEqual(listing.headers["cache-control"], "no-store")
        self.assertEqual(listing.json()["documents"], [
            {key: doc[key] for key in ("id", "title", "updatedAt", "version")} for doc in (saved, second)
        ])
        self.assertEqual(self.client.patch(destination, json=changes).status_code, 409)
        self.assertEqual(self.client.delete(destination + "?version=1").status_code, 409)
        self.assertEqual(self.client.get(destination).json(), saved)
        self.assertEqual(self.client.delete(destination + "?version=2").json(), {"deleted": True})
        self.assertEqual(self.client.get(destination).status_code, 404)

    def test_documents_cannot_cross_projects_and_are_removed_with_their_owner(self):
        first = f"{self.projects}/{self.create('First')}"
        other = f"{self.projects}/{self.create('Other')}"
        body = {"title": "Draft", "content": "Private"}
        doc = self.client.post(first + "/documents", json=body).json()
        path = f"/documents/{doc['id']}"
        self.assertEqual(self.client.get(other + "/documents").json(), {"documents": []})
        self.assertEqual(self.client.get(other + path).status_code, 404)
        self.assertEqual(self.client.patch(other + path, json={**body, "version": 1}).status_code, 404)
        self.assertEqual(self.client.delete(other + path + "?version=1").status_code, 404)
        self.assertEqual(self.client.get(first + path).json(), doc)
        self.client.delete(first)
        self.assertEqual(self.client.get(first + "/documents").status_code, 404)
        self.assertEqual(self.client.post(first + "/documents", json=body).status_code, 404)
        self.assertEqual(self.db.execute("SELECT count(*) FROM desktop_documents").fetchone()[0], 0)

    def test_document_input_limits_and_required_version(self):
        url = f"{self.projects}/{self.create('Limits')}/documents"
        body = {"title": "x" * 100, "content": "a" * 200_000}
        doc = self.client.post(url, json=body).json()
        destination = f"{url}/{doc['id']}"
        for invalid in ({"title": " "}, {"title": "x" * 101}, {"content": "b" * 200_001}):
            self.assertEqual(self.client.post(url, json={**body, **invalid}).status_code, 422)
        changes = {"title": "New", "content": ""}
        for invalid in ({}, {"version": True}, {"version": 0}, {"version": "1"}):
            self.assertEqual(self.client.patch(destination, json={**changes, **invalid}).status_code, 422)
        self.assertEqual(self.client.delete(destination).status_code, 422)
        self.assertEqual(self.client.get(destination).json(), doc)

    def test_names_and_persistence(self):
        for name in (" ", "a" * 81, None, 43):
            self.assertEqual(self.client.post(self.projects, json={"name": name}).status_code, 422)
        trip = self.create("  Trip  ")
        home = self.create("Home")
        session.init_db()
        self.assertEqual(self.client.get(self.projects).json()["projects"], [
            {"name": "Home", "id": home}, {"name": "Trip", "id": trip},
        ])
        self.assertEqual(self.client.post(self.projects, json={"name": "TRIP"}).status_code, 409)
        url = f"{self.projects}/{trip}"
        self.assertEqual(self.client.patch(url, json={"name": "home"}).status_code, 409)
        self.assertEqual(self.client.patch(url, json={"name": "Away"}).json(), {"name": "Away", "id": trip})
        self.assertEqual(self.client.delete(url).json(), {"deleted": True})
        self.assertEqual(self.client.patch(url, json={"name": "Gone"}).status_code, 404)

    def test_membership_only_changes_by_explicit_move(self):
        first, second = self.create("First"), self.create("Second")
        original = {**self.message, "projectId": first}
        self.assertEqual(self.client.put(self.turn, json=original).json()["projectId"], first)
        before = self.client.get(self.chats).json()["chats"][0]
        self.assertEqual(before["projectId"], first)
        moved = self.client.patch(self.chat, json={"projectId": second}).json()
        self.assertEqual(moved, {**before, "projectId": second})
        self.assertEqual(self.client.patch(self.chat, json={"pinned": True}).json()["projectId"], second)
        self.assertEqual(self.client.put(self.turn, json=original).json()["projectId"], second)
        self.assertNotIn("projectId", self.client.patch(self.chat, json={"projectId": None}).json())
        self.assertNotIn("projectId", self.client.put(self.turn, json=original).json())
        self.assertEqual(self.client.patch(self.chat, json={"projectId": "bad"}).status_code, 422)

    def test_delete_unassigns_chat_and_branch_and_rejects_stale_assignments(self):
        project = self.create("Archive")
        original = {**self.message, "projectId": project}
        self.client.put(self.turn, json=original)
        branch = self.client.post(self.turn + "/branch", json={"question": "Edit", "model": "gpt-6-luna"}).json()
        self.assertEqual(branch["projectId"], project)
        self.client.delete(f"{self.projects}/{project}")
        self.assertNotIn("projectId", self.client.put(self.turn, json=original).json())
        self.assertEqual(self.client.patch(self.chat, json={"projectId": project}).status_code, 404)
        new_turn = f"{self.chats}/{uuid4()}/turns/{uuid4()}"
        self.assertEqual(self.client.put(new_turn, json=original).status_code, 404)
        chats = self.client.get(self.chats).json()["chats"]
        self.assertEqual(len(chats), 2)
        for chat in chats:
            self.assertNotIn("projectId", chat)
            self.assertTrue(self.client.get(f"{self.chats}/{chat['id']}").json()["exchanges"])
