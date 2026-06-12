"""File upload, download, streaming, and deletion service."""

import mimetypes
import uuid
from pathlib import Path

from fastapi import UploadFile

from portal.api.database import Database

STORAGE_DIR = Path(__file__).resolve().parent.parent / "portal_data" / "uploads"
STORAGE_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_VIDEO_TYPES = {"video/mp4", "video/webm", "video/quicktime", "video/x-msvideo"}
ALLOWED_DOC_TYPES = {
    "application/pdf",
    "text/plain",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}
MAX_VIDEO_SIZE = 500 * 1024 * 1024  # 500 MB
MAX_DOC_SIZE = 10 * 1024 * 1024  # 10 MB


def classify_mime(mime_type: str) -> str:
    if mime_type in ALLOWED_VIDEO_TYPES:
        return "video"
    if (
        mime_type in ALLOWED_DOC_TYPES
        or mime_type.startswith("text/")
        or mime_type == "application/pdf"
    ):
        return "document"
    raise ValueError(f"Unsupported file type: {mime_type}")


async def save_upload(user_id: str, file: UploadFile) -> dict:
    content = await file.read()
    size = len(content)
    mime_type = (
        file.content_type
        or mimetypes.guess_type(file.filename or "")[0]
        or "application/octet-stream"
    )

    ftype = classify_mime(mime_type)
    if ftype == "video" and size > MAX_VIDEO_SIZE:
        raise ValueError(
            f"Video file too large: {size / 1024 / 1024:.1f} MB (max 500 MB)"
        )
    if ftype == "document" and size > MAX_DOC_SIZE:
        raise ValueError(f"Document too large: {size / 1024 / 1024:.1f} MB (max 10 MB)")

    file_id = str(uuid.uuid4())
    ext = Path(file.filename or "file").suffix
    stored_name = f"{file_id}{ext}"
    storage_path = STORAGE_DIR / stored_name
    storage_path.write_bytes(content)

    thumbnail_path = None
    duration_sec = None
    if ftype == "video":
        thumbnail_path = str(generate_thumbnail(storage_path))
        duration_sec = get_video_duration(storage_path)

    return {
        "id": file_id,
        "user_id": user_id,
        "filename": stored_name,
        "original_name": file.filename or "unnamed",
        "mime_type": mime_type,
        "size_bytes": size,
        "storage_path": str(storage_path),
        "thumbnail_path": thumbnail_path,
        "duration_sec": duration_sec,
        "tags": "[]",
    }


def generate_thumbnail(video_path: Path, time_offset: float = 1.0) -> Path:
    """Extract a thumbnail from a video using ffmpeg."""
    thumb_path = video_path.parent / f"{video_path.stem}_thumb.jpg"
    try:
        import subprocess

        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-i",
                str(video_path),
                "-ss",
                str(time_offset),
                "-vframes",
                "1",
                "-q:v",
                "2",
                str(thumb_path),
            ],
            capture_output=True,
            timeout=10,
        )
    except Exception:
        thumb_path.write_bytes(b"")  # empty placeholder
    return thumb_path


def get_video_duration(video_path: Path) -> int | None:
    """Return video duration in seconds using ffprobe."""
    try:
        import json
        import subprocess

        result = subprocess.run(
            [
                "ffprobe",
                "-v",
                "quiet",
                "-print_format",
                "json",
                "-show_format",
                str(video_path),
            ],
            capture_output=True,
            text=True,
            timeout=10,
        )
        data = json.loads(result.stdout)
        return int(float(data["format"].get("duration", 0)))
    except Exception:
        return None


class FileService:
    def __init__(self, db: Database) -> None:
        self.db = db

    async def upload(self, user_id: str, file: UploadFile) -> dict:
        meta = await save_upload(user_id, file)
        await self.db.execute(
            """INSERT INTO files
               (id, user_id, filename, original_name, mime_type, size_bytes,
                storage_path, thumbnail_path, duration_sec, tags)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                meta["id"],
                user_id,
                meta["filename"],
                meta["original_name"],
                meta["mime_type"],
                meta["size_bytes"],
                meta["storage_path"],
                meta["thumbnail_path"],
                meta["duration_sec"],
                meta["tags"],
            ),
        )
        return meta

    async def list_files(self, user_id: str, ftype: str = "all") -> list[dict]:
        sql = "SELECT * FROM files WHERE user_id = ?"
        params: tuple = (user_id,)
        if ftype == "video":
            sql += " AND mime_type IN ('video/mp4','video/webm','video/quicktime','video/x-msvideo')"
        elif ftype == "document":
            sql += " AND mime_type NOT IN ('video/mp4','video/webm','video/quicktime','video/x-msvideo')"
        sql += " ORDER BY uploaded_at DESC"
        return await self.db.fetchall(sql, params)

    async def get_file(self, file_id: str, user_id: str) -> dict | None:
        row = await self.db.fetchone(
            "SELECT * FROM files WHERE id = ? AND user_id = ?", (file_id, user_id)
        )
        return row

    async def delete_file(self, file_id: str, user_id: str) -> bool:
        row = await self.db.fetchone(
            "SELECT * FROM files WHERE id = ? AND user_id = ?", (file_id, user_id)
        )
        if not row:
            return False
        try:
            p = Path(row["storage_path"])
            if p.exists():
                p.unlink()
            thumb = Path(row["thumbnail_path"] if row.get("thumbnail_path") else "")
            if thumb.exists():
                thumb.unlink()
        except OSError:
            pass
        await self.db.execute("DELETE FROM files WHERE id = ?", (file_id,))
        return True

    async def stream_path(self, file_id: str, user_id: str) -> str | None:
        row = await self.get_file(file_id, user_id)
        if row and row["mime_type"].startswith("video"):
            return row["storage_path"]
        return None
