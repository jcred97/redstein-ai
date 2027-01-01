import sqlite3
import unittest
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

from app.db import session
from app.main import app


class DesktopProfileTests(unittest.TestCase):
    url = "/api/desktop/profile"

    def setUp(self):
        folder = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch.object(session, "SQLITE_DIR", folder))
        self.enterContext(patch.object(session, "DB_PATH", folder / "test.db"))
        self.db = self.enterContext(closing(sqlite3.connect(session.DB_PATH, check_same_thread=False)))
        self.db.row_factory = sqlite3.Row
        self.enterContext(patch.object(session, "get_connection", return_value=self.db))
        self.client = self.enterContext(TestClient(app))
        self.owner = {"X-Redstein-Profile": str(uuid4())}
        self.fields = {
            "fullName": "Alex Example", "preferredName": "Alex", "birthday": "2000-02-29",
            "occupation": "Designer", "country": "Canada", "timeZone": "America/Toronto",
            "language": "English", "about": "Sketching 🎨\nReading",
        }
        self.empty = {name: "" for name in self.fields}

    def test_profiles_stay_separate_across_saves_clears_and_restart(self):
        other = {"X-Redstein-Profile": str(uuid4())}
        initial = self.client.get(self.url, headers=self.owner)
        self.assertEqual(initial.json(), self.empty)
        self.assertEqual(initial.headers["cache-control"], "no-store")
        saved = self.client.put(self.url, headers=self.owner, json=self.fields)
        self.assertEqual(saved.json(), self.fields)
        self.assertEqual(saved.headers["cache-control"], "no-store")
        self.assertEqual(self.client.get(self.url, headers=other).json(), self.empty)
        second = {**self.empty, "preferredName": "Sam"}
        self.client.put(self.url, headers=other, json=second).raise_for_status()
        session.init_db()
        self.assertEqual(self.client.get(self.url, headers=self.owner).json(), self.fields)
        changed = {**self.fields, "birthday": "", "about": "", "preferredName": "Al"}
        self.client.put(self.url, headers=self.owner, json=changed).raise_for_status()
        session.init_db()
        self.assertEqual(self.client.get(self.url, headers=self.owner).json(), changed)
        self.assertEqual(self.client.get(self.url, headers=other).json(), second)
        self.client.put(self.url, headers=self.owner, json=self.empty).raise_for_status()
        self.assertEqual(self.client.get(self.url, headers=self.owner).json(), self.empty)

    def test_profile_header_is_required_and_must_be_uuid4(self):
        for value in (None, "invalid", "11111111-1111-1111-8111-111111111111"):
            headers = {} if value is None else {"X-Redstein-Profile": value}
            self.assertEqual(self.client.get(self.url, headers=headers).status_code, 422)
            self.assertEqual(self.client.put(self.url, headers=headers, json=self.fields).status_code, 422)

    def test_invalid_updates_leave_existing_profile_intact(self):
        limits = {**self.fields, "fullName": "a" * 200, "about": "b" * 4000}
        self.client.put(self.url, headers=self.owner, json=limits).raise_for_status()
        for invalid in ({"birthday": "2001-02-29"}, {"birthday": "20000229"}, {"birthday": "2000-W01-1"},
                        {"country": 123}, {"language": None}, {"about": "a" * 4001},
                        {"preferredName": "a" * 201}, {"profileId": str(uuid4())}):
            response = self.client.put(self.url, headers=self.owner, json={**self.fields, **invalid})
            self.assertEqual(response.status_code, 422)
        self.assertEqual(self.client.put(self.url, headers=self.owner, json={"about": ""}).status_code, 422)
        self.assertEqual(self.client.get(self.url, headers=self.owner).json(), limits)

    def test_upgrade_preserves_legacy_memories_without_importing_them(self):
        with self.db as db:
            db.execute("DROP TABLE desktop_profiles")
            db.execute("PRAGMA user_version = 14")
            db.execute("INSERT INTO memories(title, content) VALUES ('Name', 'Legacy')")
        session.init_db()
        self.assertEqual(self.client.get(self.url, headers=self.owner).json(), self.empty)
        self.client.put(self.url, headers=self.owner, json=self.fields).raise_for_status()
        with self.db as db:
            self.assertEqual(db.execute("PRAGMA user_version").fetchone()[0], 15)
            rows = db.execute("SELECT title, content FROM memories")
            self.assertEqual([tuple(row) for row in rows], [("Name", "Legacy")])
