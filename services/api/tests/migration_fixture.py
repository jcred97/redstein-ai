def remove_turn_routing(db):
    db.execute("ALTER TABLE messages DROP COLUMN turn_connection")
    db.execute("DROP TABLE desktop_local_only")


def remove_desktop_routing(db):
    remove_turn_routing(db)
    db.execute("ALTER TABLE conversations DROP COLUMN desktop_account_key")
    db.execute("ALTER TABLE conversations DROP COLUMN desktop_provider")
    db.execute("ALTER TABLE conversations DROP COLUMN desktop_connection")
    db.execute("ALTER TABLE conversations DROP COLUMN desktop_mode")
    db.execute("ALTER TABLE messages DROP COLUMN desktop_effort")
