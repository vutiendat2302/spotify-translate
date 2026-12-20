import socket
import time
from datetime import UTC, datetime
from typing import Annotated, Any, Literal
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session, selectinload

from spotify_translate_api import __version__
from spotify_translate_api.config import REPO_ROOT, get_settings
from spotify_translate_api.modules.auth import get_current_user
from spotify_translate_db import (
    LyricVersion,
    Playlist,
    Track,
    Translation,
    TranslationLine,
    User,
    get_db,
)

router = APIRouter(prefix="/api/v1/server", tags=["server"])

_STARTED_AT = time.monotonic()

DbSession = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]


class DatabaseStatusOut(BaseModel):
    status: Literal["up", "down"]
    latency_ms: float | None
    name: str


class ServerCountsOut(BaseModel):
    tracks: int
    lyric_versions: int
    translations: int
    translation_lines: int
    manual_edits: int
    playlists: int


class ExtensionBundleOut(BaseModel):
    available: bool
    size_bytes: int | None
    updated_at: datetime | None
    download_path: str


class ServerStatusOut(BaseModel):
    service: str
    version: str
    app_env: str
    hostname: str
    uptime_seconds: int
    public_base_url: str
    api_port: int
    web_port: int
    strict_auth: bool
    gemini_configured: bool
    gemini_model: str
    gemini_fallback_models: list[str]
    gemini_max_rpm: int
    database: DatabaseStatusOut
    counts: ServerCountsOut
    extension_bundle: ExtensionBundleOut


def _extract_db_name(database_url: str) -> str:
    parsed = urlparse(database_url)
    return parsed.path.lstrip("/") or "spotify_translate"


def _extension_bundle_path():
    return REPO_ROOT / "apps" / "spicetify" / "dist" / "spotify-translate.js"


@router.get("/status", response_model=ServerStatusOut)
def get_server_status(db: DbSession, user: CurrentUser) -> ServerStatusOut:
    settings = get_settings()

    db_status: Literal["up", "down"] = "up"
    latency_ms: float | None = None
    t0 = time.perf_counter()
    try:
        db.execute(text("SELECT 1"))
        latency_ms = round((time.perf_counter() - t0) * 1000, 2)
    except Exception:
        db_status = "down"

    counts = ServerCountsOut(
        tracks=db.scalar(select(func.count(Track.id))) or 0,
        lyric_versions=db.scalar(select(func.count(LyricVersion.id))) or 0,
        translations=(
            db.scalar(select(func.count(Translation.id)).where(Translation.user_id == user.id))
            or 0
        ),
        translation_lines=(
            db.scalar(
                select(func.count(TranslationLine.id))
                .join(Translation, TranslationLine.translation_id == Translation.id)
                .where(Translation.user_id == user.id)
            )
            or 0
        ),
        manual_edits=(
            db.scalar(
                select(func.count(TranslationLine.id))
                .join(Translation, TranslationLine.translation_id == Translation.id)
                .where(
                    Translation.user_id == user.id,
                    TranslationLine.is_manual_edit.is_(True),
                )
            )
            or 0
        ),
        playlists=(
            db.scalar(select(func.count(Playlist.id)).where(Playlist.user_id == user.id)) or 0
        ),
    )

    bundle_path = _extension_bundle_path()
    if bundle_path.is_file():
        stat = bundle_path.stat()
        bundle_info = ExtensionBundleOut(
            available=True,
            size_bytes=stat.st_size,
            updated_at=datetime.fromtimestamp(stat.st_mtime, tz=UTC),
            download_path="/api/v1/server/extension.js",
        )
    else:
        bundle_info = ExtensionBundleOut(
            available=False,
            size_bytes=None,
            updated_at=None,
            download_path="/api/v1/server/extension.js",
        )

    return ServerStatusOut(
        service="spotify-translate-api",
        version=__version__,
        app_env=settings.app_env,
        hostname=socket.gethostname(),
        uptime_seconds=max(0, int(time.monotonic() - _STARTED_AT)),
        public_base_url=settings.public_base_url.rstrip("/"),
        api_port=settings.api_port,
        web_port=settings.web_port,
        strict_auth=settings.strict_auth_enabled,
        gemini_configured=bool(settings.gemini_api_key.strip()),
        gemini_model=settings.gemini_model,
        gemini_fallback_models=settings.gemini_fallback_model_list,
        gemini_max_rpm=settings.gemini_max_rpm,
        database=DatabaseStatusOut(
            status=db_status,
            latency_ms=latency_ms,
            name=_extract_db_name(settings.database_url),
        ),
        counts=counts,
        extension_bundle=bundle_info,
    )


@router.get("/extension.js")
def download_extension_bundle() -> FileResponse:
    """Serve the pre-built Spicetify Extension bundle (contains no secrets or tokens)."""
    bundle_path = _extension_bundle_path()
    if not bundle_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Extension bundle chưa được build trên server (chạy make build-spicetify).",
        )
    return FileResponse(
        path=bundle_path,
        media_type="application/javascript; charset=utf-8",
        filename="spotify-translate.js",
        headers={"Cache-Control": "no-store"},
    )


@router.get("/export")
def export_library_snapshot(db: DbSession, user: CurrentUser) -> dict[str, Any]:
    """Export all tracks, lyrics, user translations, and playlists as JSON backup."""
    tracks = db.scalars(
        select(Track)
        .options(
            selectinload(Track.lyric_versions)
            .selectinload(LyricVersion.translations)
            .selectinload(Translation.lines)
        )
        .order_by(Track.id.asc())
    ).all()

    exported_tracks: list[dict[str, Any]] = []
    for track in tracks:
        latest_lv = (
            max(track.lyric_versions, key=lambda lv: lv.id)
            if track.lyric_versions
            else None
        )
        user_trs = (
            [tr for tr in latest_lv.translations if tr.user_id == user.id] if latest_lv else []
        )
        exported_tracks.append(
            {
                "id": track.id,
                "source": track.source,
                "external_id": track.external_id,
                "title": track.title,
                "artist": track.artist,
                "duration_ms": track.duration_ms,
                "lyric_source": latest_lv.source if latest_lv else None,
                "lines": latest_lv.lines_json if latest_lv else [],
                "translations": [
                    {
                        "id": tr.id,
                        "target_language": tr.target_language,
                        "model": tr.model,
                        "prompt_version": tr.prompt_version,
                        "updated_at": tr.updated_at.isoformat(),
                        "lines": [
                            {
                                "id": row.line_id,
                                "translation": row.translated_text,
                                "is_manual_edit": row.is_manual_edit,
                            }
                            for row in tr.lines
                        ],
                    }
                    for tr in sorted(user_trs, key=lambda item: item.target_language)
                ],
            }
        )

    playlists = db.scalars(
        select(Playlist)
        .options(selectinload(Playlist.items))
        .where(Playlist.user_id == user.id)
        .order_by(Playlist.synced_at.desc())
    ).all()

    exported_playlists = [
        {
            "id": pl.id,
            "external_id": pl.external_id,
            "name": pl.name,
            "owner_name": pl.owner_name,
            "track_count": pl.track_count,
            "synced_at": pl.synced_at.isoformat(),
            "tracks": [
                {
                    "position": item.position,
                    "external_id": item.track_external_id,
                    "title": item.title,
                    "artist": item.artist,
                    "album": item.album,
                    "duration_ms": item.duration_ms,
                }
                for item in sorted(pl.items, key=lambda x: x.position)
            ],
        }
        for pl in playlists
    ]

    return {
        "exported_at": datetime.now(tz=UTC).isoformat(),
        "version": __version__,
        "track_count": len(exported_tracks),
        "playlist_count": len(exported_playlists),
        "tracks": exported_tracks,
        "playlists": exported_playlists,
    }
