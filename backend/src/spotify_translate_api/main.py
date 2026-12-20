from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from spotify_translate_api import __version__
from spotify_translate_api.api.v1.health import router as health_router
from spotify_translate_api.api.v1.playlists import router as playlists_router
from spotify_translate_api.api.v1.server import router as server_router
from spotify_translate_api.api.v1.settings import router as settings_router
from spotify_translate_api.api.v1.tracks import router as tracks_router
from spotify_translate_api.api.v1.translations import router as translations_router
from spotify_translate_api.config import get_settings


def create_app() -> FastAPI:
    settings = get_settings()

    app = FastAPI(
        title="Spotify Translate API",
        version=__version__,
        docs_url="/docs",
        redoc_url="/redoc",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(SQLAlchemyError)
    async def handle_db_error(_request: Request, _exc: SQLAlchemyError) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"detail": "MySQL chưa kết nối (bật Docker + chạy make db-up)"},
        )

    app.include_router(health_router)
    app.include_router(server_router)
    app.include_router(playlists_router)
    app.include_router(settings_router)
    app.include_router(tracks_router)
    app.include_router(translations_router)
    return app


app = create_app()
