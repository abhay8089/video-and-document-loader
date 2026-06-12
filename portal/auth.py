"""Authentication service — password hashing, JWT, password reset."""

import secrets
import string
import uuid
from datetime import UTC, datetime, timedelta

import bcrypt
from jose import JWTError, jwt

from portal.api.database import Database

SECRET_KEY = "change-me-to-a-random-value-in-production"
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_DAYS = 7
RESET_TOKEN_EXPIRE_MINUTES = 30


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8")[:72], bcrypt.gensalt()).decode("utf-8")


def verify_password(plain: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(plain.encode("utf-8")[:72], hashed.encode("utf-8"))
    except (ValueError, TypeError):
        return False


def create_access_token(user_id: str) -> str:
    expire = datetime.now(UTC) + timedelta(days=ACCESS_TOKEN_EXPIRE_DAYS)
    to_encode = {"sub": user_id, "exp": expire}
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)


def decode_token(token: str) -> dict:
    try:
        return jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    except JWTError as exc:
        raise ValueError("Invalid or expired token") from exc


def generate_reset_token(length: int = 32) -> str:
    alphabet = string.ascii_letters + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(length))


class AuthService:
    def __init__(self, db: Database) -> None:
        self.db = db

    async def signup(self, email: str, password: str, name: str = "") -> dict:
        existing = await self.db.fetchone(
            "SELECT id FROM users WHERE email = ?", (email.lower(),)
        )
        if existing:
            raise ValueError("Email already registered")

        user_id = str(uuid.uuid4())
        await self.db.execute(
            "INSERT INTO users (id, email, password_hash, name) VALUES (?, ?, ?, ?)",
            (user_id, email.lower(), hash_password(password), name.strip()),
        )
        row = await self.db.fetchone(
            "SELECT id, email, name, created_at FROM users WHERE id = ?", (user_id,)
        )
        token = create_access_token(user_id)
        return {"user": row, "access_token": token}

    async def login(self, email: str, password: str) -> dict:
        row = await self.db.fetchone(
            "SELECT id, email, password_hash, name, created_at FROM users WHERE email = ?",
            (email.lower(),),
        )
        if not row or not verify_password(password, row["password_hash"]):
            raise ValueError("Invalid email or password")
        token = create_access_token(row["id"])
        return {
            "user": {k: v for k, v in row.items() if k != "password_hash"},
            "access_token": token,
        }

    async def get_user(self, user_id: str) -> dict:
        row = await self.db.fetchone(
            "SELECT id, email, name, created_at FROM users WHERE id = ?", (user_id,)
        )
        if not row:
            raise ValueError("User not found")
        return row

    async def forgot_password(self, email: str) -> str | None:
        row = await self.db.fetchone(
            "SELECT id FROM users WHERE email = ?", (email.lower(),)
        )
        if not row:
            return None
        token = generate_reset_token()
        expires = datetime.now(UTC) + timedelta(minutes=RESET_TOKEN_EXPIRE_MINUTES)
        reset_id = str(uuid.uuid4())
        await self.db.execute(
            "INSERT INTO password_resets (id, user_id, token, expires_at) VALUES (?, ?, ?, ?)",
            (reset_id, row["id"], token, expires.isoformat()),
        )
        return token

    async def reset_password(self, token: str, new_password: str) -> bool:
        row = await self.db.fetchone(
            "SELECT id, user_id, expires_at FROM password_resets WHERE token = ?", (token,)
        )
        if not row:
            raise ValueError("Invalid or expired reset token")
        if datetime.fromisoformat(row["expires_at"]) < datetime.now(UTC):
            await self.db.execute(
                "DELETE FROM password_resets WHERE id = ?", (row["id"],)
            )
            raise ValueError("Reset token has expired")
        await self.db.execute(
            "UPDATE users SET password_hash = ? WHERE id = ?",
            (hash_password(new_password), row["user_id"]),
        )
        await self.db.execute(
            "DELETE FROM password_resets WHERE id = ?", (row["id"],)
        )
        return True

    def get_user_id_from_token(self, token: str) -> str:
        payload = decode_token(token)
        return payload["sub"]
