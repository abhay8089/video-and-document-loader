"""History service — track file views, list and delete history entries."""

from datetime import UTC, datetime

from portal.api.database import Database


class HistoryService:
    def __init__(self, db: Database) -> None:
        self.db = db

    async def record_view(self, user_id: str, file_id: str) -> None:
        await self.db.execute(
            """INSERT INTO history (id, user_id, file_id, viewed_at)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(user_id, file_id) DO UPDATE SET viewed_at = ?""",
            (
                f"{user_id}_{file_id}",
                user_id,
                file_id,
                datetime.now(UTC).isoformat(),
                datetime.now(UTC).isoformat(),
            ),
        )

    async def list_history(self, user_id: str, ftype: str = "all") -> list[dict]:
        sql = """
            SELECT h.*, f.original_name, f.mime_type, f.size_bytes,
                   f.thumbnail_path, f.duration_sec, f.uploaded_at
            FROM history h
            JOIN files f ON h.file_id = f.id
            WHERE h.user_id = ?
        """
        params: tuple = (user_id,)
        if ftype == "video":
            sql += " AND f.mime_type LIKE 'video%'"
        elif ftype == "document":
            sql += " AND f.mime_type NOT LIKE 'video%'"
        sql += " ORDER BY h.viewed_at DESC"
        return await self.db.fetchall(sql, params)

    async def delete_entry(self, user_id: str, file_id: str) -> bool:
        sql = "DELETE FROM history WHERE user_id = ? AND file_id = ?"
        cur = await self.db.execute(sql, (user_id, file_id))
        return cur.rowcount > 0

    async def search_history(self, user_id: str, query: str) -> list[dict]:
        q = f"%{query}%"
        sql = """
            SELECT h.*, f.original_name, f.mime_type, f.size_bytes,
                   f.thumbnail_path, f.duration_sec, f.uploaded_at
            FROM history h
            JOIN files f ON h.file_id = f.id
            WHERE h.user_id = ? AND f.original_name LIKE ?
            ORDER BY h.viewed_at DESC
        """
        return await self.db.fetchall(sql, (user_id, q))
