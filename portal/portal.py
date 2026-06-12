"""Portal application factory.

Run with:  fcc-portal serve
"""

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles

from portal.api.auth_routes import router as auth_router
from portal.api.database import Database
from portal.api.file_routes import router as file_router
from portal.api.history_routes import router as history_router
from portal.files import STORAGE_DIR

STATIC_DIR = Path(__file__).resolve().parent / "static"


@asynccontextmanager
async def lifespan(app: FastAPI):
    db = Database()
    await db.init()
    app.state.db = db
    yield


def create_app() -> FastAPI:
    app = FastAPI(
        title="FCC Portal",
        description="Auth + File Upload + Video Player + History",
        version="1.0.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(auth_router)
    app.include_router(file_router)
    app.include_router(history_router)

    # Uploaded files
    app.mount("/uploads", StaticFiles(directory=str(STORAGE_DIR)), name="uploads")
    # Frontend SPA assets
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="portal-static")

    @app.get("/", response_class=HTMLResponse)
    async def root():
        index = STATIC_DIR / "index.html"
        return index.read_text(encoding="utf-8")

    return app
