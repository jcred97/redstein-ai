from contextlib import closing
from uuid import UUID

from app.db.session import get_connection


def get_profile(profile_id: UUID) -> dict[str, str] | None:
    with closing(get_connection()) as connection:
        row = connection.execute(
            """SELECT full_name AS fullName, preferred_name AS preferredName, birthday,
                      occupation, country, time_zone AS timeZone, language, about
               FROM desktop_profiles WHERE profile_id = ?""",
            (str(profile_id),),
        ).fetchone()
        return dict(row) if row else None


def save_profile(profile_id: UUID, fields: dict[str, str]):
    with closing(get_connection()) as connection, connection:
        connection.execute(
            """INSERT INTO desktop_profiles (
                   profile_id, full_name, preferred_name, birthday, occupation, country, time_zone, language, about
               ) VALUES (
                   :profile_id, :fullName, :preferredName, :birthday, :occupation, :country, :timeZone, :language, :about
               )
               ON CONFLICT(profile_id) DO UPDATE SET
                   full_name = excluded.full_name, preferred_name = excluded.preferred_name,
                   birthday = excluded.birthday, occupation = excluded.occupation,
                   country = excluded.country, time_zone = excluded.time_zone,
                   language = excluded.language, about = excluded.about""",
            {**fields, "profile_id": str(profile_id)},
        )
