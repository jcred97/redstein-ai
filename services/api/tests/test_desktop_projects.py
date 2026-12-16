import base64
import sqlite3
import unittest
from contextlib import closing
from unittest.mock import patch
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import desktop_chats, desktop_projects
from app.db import conversation_repository, project_repository, session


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

    def test_migrate_existing_project_then_save_and_clear_instructions(self):
        project = self.create("Existing")
        self.client.put(self.turn, json={**self.message, "projectId": project})
        with self.db:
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
