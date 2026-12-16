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
