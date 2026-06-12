"""File upload/list/stream/delete routes."""
import os

from fastapi import (
    APIRouter,
    File,
    HTTPException,
    Query,
    Request,
    UploadFile,
    status,
)
from fastapi.responses import FileResponse

from portal.api.database import Database
from portal.files import FileService

router = APIRouter(prefix="/api/files", tags=["files"])


def _require_user(request: Request) -> str:
    token = request.cookies.get("access_token")
    if not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    try:
        # lazy import to avoid circular
        from portal.auth import AuthService

        return AuthService(request.app.state.db).get_user_id_from_token(token)
    except Exception:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid token") from None


@router.post("/upload", status_code=201)
async def upload(request: Request, file: UploadFile = File(...)):
    if not file.filename:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No file selected")
    if file.size and file.size > 500 * 1024 * 1024:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "File too large (max 500 MB)")

    user_id = _require_user(request)
    try:
        meta = await FileService(request.app.state.db).upload(user_id, file)
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc

    return {"file": meta}


@router.get("")
async def list_files(
    request: Request,
    ftype: str = Query("all", pattern="^(all|video|document)$"),
):
    user_id = _require_user(request)
    files = await FileService(request.app.state.db).list_files(user_id, ftype)
    return {"files": files}


@router.get("/{file_id}")
async def get_file(request: Request, file_id: str):
    user_id = _require_user(request)
    row = await FileService(request.app.state.db).get_file(file_id, user_id)
    if not row:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File not found")
    return {"file": row}


@router.get("/{file_id}/stream")
async def stream_file(request: Request, file_id: str):
    user_id = _require_user(request)
    db = request.app.state.db
    path = await FileService(db).stream_path(file_id, user_id)
    if not path:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Video not found or not streamable")

    entry = await FileService(db).get_file(file_id, user_id)
    mime = (entry or {}).get("mime_type", "video/mp4")
    return FileResponse(
        path, media_type=mime, filename=os.path.basename(path)
    )


@router.delete("/{file_id}")
async def delete_file(request: Request, file_id: str):
    user_id = _require_user(request)
    ok = await FileService(request.app.state.db).delete_file(file_id, user_id)
    if not ok:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File not found")
    return {"message": "File deleted"}
