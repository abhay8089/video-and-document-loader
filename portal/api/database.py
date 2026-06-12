"""SQLite database service for the portal."""

from pathlib import Path

import aiosqlite

DB_PATH = Path(__file__).resolve().parent.parent.parent / "portal_data.db"

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,
    email         TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    name          TEXT DEFAULT '',
    created_at    TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS files (
    id            TEXT PRIMARY KEY,
    user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    filename      TEXT NOT NULL,
    original_name TEXT NOT NULL,
    mime_type     TEXT NOT NULL,
    size_bytes    INTEGER NOT NULL,
    storage_path  TEXT NOT NULL,
    thumbnail_path TEXT,
    duration_sec  INTEGER,
    tags          TEXT DEFAULT '[]',
    uploaded_at   TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS history (
    id            TEXT PRIMARY KEY,
    user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    file_id       TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    viewed_at     TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, file_id)
);

CREATE TABLE IF NOT EXISTS password_resets (
    id        TEXT PRIMARY KEY,
    user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token     TEXT NOT NULL,
    expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_files_user    ON files(user_id);
CREATE INDEX IF NOT EXISTS idx_history_user  ON history(user_id);
CREATE INDEX IF NOT EXISTS idx_history_viewed ON history(user_id, viewed_at DESC);
CREATE INDEX IF NOT EXISTS idx_reset_token  ON password_resets(token);
"""


class Database:
    """Async wrapper around aiosqlite."""

    def __init__(self, db_path: Path | None = None) -> None:
        self.db_path = db_path or DB_PATH

    async def init(self) -> None:
        async with aiosqlite.connect(self.db_path) as db:
            await db.executescript(SCHEMA)
            await db.commit()

    async def execute(self, sql: str, params: tuple = ()) -> aiosqlite.Cursor:
        async with aiosqlite.connect(self.db_path) as db:
            db.row_factory = aiosqlite.Row
            cur = await db.execute(sql, params)
            await db.commit()
            return cur

    async def fetchone(self, sql: str, params: tuple = ()) -> dict | None:
        async with aiosqlite.connect(self.db_path) as db:
            db.row_factory = aiosqlite.Row
            async with db.execute(sql, params) as cur:
                row = await cur.fetchone()
                return dict(row) if row else None

    async def fetchall(self, sql: str, params: tuple = ()) -> list[dict]:
        async with aiosqlite.connect(self.db_path) as db:
            db.row_factory = aiosqlite.Row
            async with db.execute(sql, params) as cur:
                return [dict(r) for r in await cur.fetchall()]

    async def executemany(self, sql: str, params_list: list[tuple]) -> None:
        async with aiosqlite.connect(self.db_path) as db:
            db.row_factory = aiosqlite.Row
            await db.executemany(sql, params_list)
            await db.commit()
