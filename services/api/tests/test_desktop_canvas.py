import sqlite3
import unittest
from contextlib import closing
from unittest.mock import patch
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import desktop_canvas, desktop_projects
from app.db import canvas_repository, project_repository, session


class DesktopCanvasTests(unittest.TestCase):
    url = "/api/desktop/canvas/documents"

    def setUp(self):
        self.db = self.enterContext(closing(sqlite3.connect(":memory:", check_same_thread=False)))
        self.db.row_factory = sqlite3.Row
        for module in (session, canvas_repository, project_repository):
            self.enterContext(patch.object(module, "get_connection", return_value=self.db))
        session.init_db()
        app = FastAPI()
        app.include_router(desktop_canvas.router)
        app.include_router(desktop_projects.router)
        self.client = self.enterContext(TestClient(app))

    def test_save_without_a_chat_or_project_and_reopen_in_update_order(self):
        self.assertEqual(self.client.get(self.url).json(), {"documents": []})
        body = {"title": "  Ideas  ", "content": "  # Cebu 🌊\n\n"}
        first = self.client.post(self.url, json=body).json()
        self.assertEqual(first["title"], "Ideas")
        self.assertEqual(first["content"], body["content"])
        self.assertEqual(first["version"], 1)
        second = self.client.post(self.url, json={"title": "Blank", "content": ""}).json()
        path = f"{self.url}/{first['id']}"
        changes = {"title": "Plan", "content": "Day one\n", "version": 1}
        saved = self.client.patch(path, json=changes).json()
        self.assertEqual(saved["version"], 2)
        self.assertEqual(saved["id"], first["id"])
        self.assertEqual(saved["content"], changes["content"])
        self.assertEqual(saved["title"], changes["title"])
        session.init_db()
        listing = self.client.get(self.url)
        self.assertEqual(listing.headers["cache-control"], "no-store")
        self.assertEqual(listing.json()["documents"], [
            {key: doc[key] for key in ("id", "title", "version", "updatedAt")} for doc in (saved, second)
        ])
        self.assertEqual(self.client.patch(path, json=changes).status_code, 409)
        self.assertEqual(self.client.delete(path + "?version=1").status_code, 409)
        reopened = self.client.get(path)
        self.assertEqual(reopened.headers["cache-control"], "no-store")
        self.assertEqual(reopened.json(), saved)
        self.assertEqual(self.client.delete(path + "?version=2").json(), {"deleted": True})
        self.assertEqual(self.client.get(path).status_code, 404)
        self.assertEqual(self.db.execute("SELECT count(*) FROM desktop_projects").fetchone()[0], 0)
        self.assertEqual(self.db.execute("SELECT count(*) FROM conversations").fetchone()[0], 0)

    def test_existing_project_documents_stay_separate_after_upgrade(self):
        projects = "/api/desktop/projects"
        project = self.client.post(projects, json={"name": "Trip"}).json()
        legacy = f"{projects}/{project['id']}/documents"
        body = {"title": "Trip", "content": "Notes"}
        original = self.client.post(legacy, json=body).json()
        with self.db:
            self.db.execute("DROP TABLE desktop_canvas_documents")
        session.init_db()
        self.assertEqual(self.client.get(self.url).json(), {"documents": []})
        draft = self.client.post(self.url, json=body).json()
        for library, foreign in ((legacy, draft), (self.url, original)):
            path = f"{library}/{foreign['id']}"
            self.assertEqual(self.client.get(path).status_code, 404)
            self.assertEqual(self.client.patch(path, json={**body, "version": 1}).status_code, 404)
            self.assertEqual(self.client.delete(path + "?version=1").status_code, 404)
        self.assertEqual(self.client.get(f"{legacy}/{original['id']}").json(), original)
        self.client.delete(f"{projects}/{project['id']}").raise_for_status()
        self.assertEqual(self.client.get(f"{self.url}/{draft['id']}").json(), draft)

    def test_reject_invalid_content_versions_and_coding_requests(self):
        body = {"title": "Title", "content": "Content"}
        for invalid in ({"title": " "}, {"title": "x" * 101}, {"content": "a" * 200_001},
                        {"projectId": str(uuid4())}):
            self.assertEqual(self.client.post(self.url, json={**body, **invalid}).status_code, 422)
        doc = self.client.post(self.url, json=body).json()
        path = f"{self.url}/{doc['id']}"
        for invalid in ({}, {"version": True}, {"version": 0}, {"version": "1"}):
            self.assertEqual(self.client.patch(path, json={**body, **invalid}).status_code, 422)
        self.assertEqual(self.client.delete(path).status_code, 422)
        for method, url, payload in (
            ("GET", self.url, None), ("POST", self.url, body), ("GET", path, None),
            ("PATCH", path, {**body, "version": 1}), ("DELETE", path, None),
        ):
            query = {"workspace": "coding", "version": 1}
            self.assertEqual(self.client.request(method, url, params=query, json=payload).status_code, 422)
        self.assertEqual(self.client.get(path).json(), doc)
