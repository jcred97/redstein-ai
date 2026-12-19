def remove_deleted_chat_workspace(db):
    db.execute("ALTER TABLE desktop_local_only DROP COLUMN workspace")
    db.execute("ALTER TABLE deleted_desktop_chats DROP COLUMN workspace")


def remove_workspaces(db):
    remove_deleted_chat_workspace(db)
    db.execute("ALTER TABLE conversations DROP COLUMN desktop_workspace")
    db.execute(
        """CREATE TABLE desktop_projects_v11 (
            id TEXT PRIMARY KEY NOT NULL,
            name TEXT NOT NULL,
            name_key TEXT UNIQUE NOT NULL,
            instructions TEXT NOT NULL DEFAULT ''
        )"""
    )
    db.execute(
        """INSERT INTO desktop_projects_v11 (id, name, name_key, instructions)
           SELECT id, name, name_key, instructions FROM desktop_projects"""
    )
    db.execute("DROP TABLE desktop_projects")
    db.execute("ALTER TABLE desktop_projects_v11 RENAME TO desktop_projects")


def remove_turn_routing(db):
    remove_workspaces(db)
    db.execute("ALTER TABLE messages DROP COLUMN turn_connection")
    db.execute("DROP TABLE desktop_local_only")


def remove_desktop_routing(db):
    remove_turn_routing(db)
    db.execute("ALTER TABLE conversations DROP COLUMN desktop_account_key")
    db.execute("ALTER TABLE conversations DROP COLUMN desktop_provider")
    db.execute("ALTER TABLE conversations DROP COLUMN desktop_connection")
    db.execute("ALTER TABLE conversations DROP COLUMN desktop_mode")
    db.execute("ALTER TABLE messages DROP COLUMN desktop_effort")
