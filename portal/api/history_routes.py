"""History CRUD routes."""

from fastapi import APIRouter, HTTPException, Query, Request, status

from portal.api.database import Database
from portal.history import HistoryService

router = APIRouter(prefix="/api/history", tags=["history"])


def _require_user(request: Request) -> str:
    token = request.cookies.get("access_token")
    if not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    try:
        return (
            __import__("portal.auth", fromlist=["AuthService"])
            .AuthService(request.app.state.db)
            .get_user_id_from_token(token)
        )
    except Exception:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid token")


@router.get("")
async def list_history(
    request: Request, ftype: str = Query("all", pattern="^(all|video|document)$")
):
    user_id = _require_user(request)
    entries = await HistoryService(request.app.state.db).list_history(user_id, ftype)
    return {"history": entries}


@router.post("/{file_id}/view")
async def record_view(request: Request, file_id: str):
    user_id = _require_user(request)
    service = HistoryService(request.app.state.db)
    await service.record_view(user_id, file_id)
    return {"message": "Recorded"}


@router.delete("/{file_id}")
async def delete_history(request: Request, file_id: str):
    user_id = _require_user(request)
    db: Database = request.app.state.db
    # Verify file belongs to user
    from portal.files import FileService

    row = await FileService(db).get_file(file_id, user_id)
    if not row:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File not found")

    ok = await HistoryService(db).delete_entry(user_id, file_id)
    return {"deleted": ok}
