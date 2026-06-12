"""Auth API routes."""
from fastapi import APIRouter, HTTPException, Request, Response, status
from fastapi.responses import JSONResponse

from portal.api.database import Database
from portal.auth import AuthService

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _set_cookie(response: JSONResponse, token: str) -> JSONResponse:
    response.set_cookie(
        key="access_token",
        value=token,
        httponly=True,
        secure=False,
        samesite="lax",
        max_age=7 * 24 * 3600,
    )
    return response


@router.post("/signup", status_code=201)
async def signup(request: Request):
    body = await request.json()
    email = (body.get("email") or "").strip()
    password = body.get("password") or ""
    name = (body.get("name") or "").strip()

    if not email or not password:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Email and password required")
    if len(password) < 8:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, "Password must be 8+ characters"
        )
    if "@" not in email:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid email format")

    db: Database = request.app.state.db
    service = AuthService(db)
    result = await service.signup(email, password, name)

    resp = JSONResponse({"user": result["user"]}, status_code=201)
    return _set_cookie(resp, result["access_token"])


@router.post("/login")
async def login(request: Request):
    body = await request.json()
    email = (body.get("email") or "").strip()
    password = body.get("password") or ""

    if not email or not password:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Email and password required")

    db: Database = request.app.state.db
    service = AuthService(db)
    result = await service.login(email, password)

    resp = JSONResponse({"user": result["user"]})
    return _set_cookie(resp, result["access_token"])


@router.post("/logout")
async def logout(response: Response):
    response.delete_cookie("access_token", samesite="lax")
    return {"message": "Logged out successfully"}


@router.get("/me")
async def me(request: Request):
    token = request.cookies.get("access_token")
    if not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")

    db: Database = request.app.state.db
    service = AuthService(db)
    try:
        user_id = service.get_user_id_from_token(token)
    except ValueError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid token") from None

    user = await service.get_user(user_id)
    return {"user": user}


@router.post("/forgot-password")
async def forgot_password(request: Request):
    body = await request.json()
    email = (body.get("email") or "").strip()
    if not email:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Email required")

    db: Database = request.app.state.db
    service = AuthService(db)
    token = await service.forgot_password(email)
    return {
        "message": "If the email exists a reset token has been generated",
        "token": token,
    }


@router.post("/reset-password")
async def reset_password(request: Request):
    body = await request.json()
    token = (body.get("token") or "").strip()
    new_password = body.get("password") or ""

    if not token or not new_password:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, "Token and new password required"
        )
    if len(new_password) < 8:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, "Password must be 8+ characters"
        )

    db: Database = request.app.state.db
    service = AuthService(db)
    await service.reset_password(token, new_password)
    return {"message": "Password reset successful"}
