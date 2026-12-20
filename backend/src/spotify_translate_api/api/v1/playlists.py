from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session, selectinload

from spotify_translate_ai.providers import AIRateLimitError, AITranslationError
from spotify_translate_ai.schemas import TargetLanguage
from spotify_translate_api.integrations.ai_client import create_ai_provider
from spotify_translate_api.integrations.lrclib import (
    LyricsFetchError,
    LyricsInstrumentalError,
    LyricsNotFoundError,
    detect_source_language,
    fetch_lyrics_from_lrclib,
    get_recommended_targets,
)
from spotify_translate_api.modules.auth import get_current_user
from spotify_translate_api.modules.translations.service import (
    get_or_create_translation,
    resolve_track_and_lyric_version,
)
from spotify_translate_db import (
    LyricVersion,
    Playlist,
    PlaylistTrack,
    Track,
    Translation,
    User,
    get_db,
)

router = APIRouter(prefix="/api/v1/playlists", tags=["playlists"])

DbSession = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]


class SyncPlaylistTrackIn(BaseModel):
    external_id: str = Field(min_length=1, max_length=191)
    title: str = Field(min_length=1, max_length=255)
    artist: str = Field(default="Unknown Artist", max_length=255)
    album: str | None = Field(default=None, max_length=255)
    duration_ms: int | None = None
    image_url: str | None = Field(default=None, max_length=512)


class SyncPlaylistIn(BaseModel):
    external_id: str = Field(min_length=1, max_length=191)
    name: str = Field(min_length=1, max_length=255)
    description: str | None = None
    owner_name: str | None = Field(default=None, max_length=255)
    image_url: str | None = Field(default=None, max_length=512)
    tracks: list[SyncPlaylistTrackIn] = Field(default_factory=list, max_length=2000)


class SyncPlaylistsRequest(BaseModel):
    playlists: list[SyncPlaylistIn] = Field(min_length=1, max_length=200)


class SyncPlaylistsResponse(BaseModel):
    synced_playlists: int
    synced_tracks: int


class PlaylistSummaryOut(BaseModel):
    id: int
    external_id: str
    name: str
    description: str | None
    owner_name: str | None
    image_url: str | None
    track_count: int
    saved_track_count: int
    translated_track_count: int
    synced_at: datetime


class PlaylistListResponse(BaseModel):
    items: list[PlaylistSummaryOut]
    total: int


class PlaylistTrackOut(BaseModel):
    position: int
    external_id: str
    title: str
    artist: str
    album: str | None
    duration_ms: int | None
    image_url: str | None
    library_track_id: int | None
    available_languages: list[str]


class PlaylistDetailResponse(BaseModel):
    id: int
    external_id: str
    name: str
    description: str | None
    owner_name: str | None
    image_url: str | None
    track_count: int
    saved_track_count: int
    translated_track_count: int
    synced_at: datetime
    tracks: list[PlaylistTrackOut]


def _load_track_status_map(
    db: Session,
    user_id: int,
    external_ids: set[str],
) -> dict[str, tuple[int, list[str]]]:
    """Return mapping external_id -> (track_id, sorted available_languages)."""
    if not external_ids:
        return {}

    tracks = db.scalars(
        select(Track)
        .options(
            selectinload(Track.lyric_versions).selectinload(LyricVersion.translations)
        )
        .where(Track.external_id.in_(external_ids))
    ).all()

    result: dict[str, tuple[int, list[str]]] = {}
    for track in tracks:
        latest_lv = (
            max(track.lyric_versions, key=lambda lv: lv.id)
            if track.lyric_versions
            else None
        )
        langs = (
            sorted({tr.target_language for tr in latest_lv.translations if tr.user_id == user_id})
            if latest_lv
            else []
        )
        result[track.external_id] = (track.id, langs)
    return result


@router.post("/sync", response_model=SyncPlaylistsResponse)
def sync_playlists(
    payload: SyncPlaylistsRequest,
    db: DbSession,
    user: CurrentUser,
) -> SyncPlaylistsResponse:
    synced_playlists = 0
    synced_tracks = 0
    now_naive = datetime.now(tz=UTC).replace(tzinfo=None)

    for pl_in in payload.playlists:
        existing = db.scalar(
            select(Playlist).where(
                Playlist.user_id == user.id,
                Playlist.external_id == pl_in.external_id,
            )
        )
        if existing is None:
            existing = Playlist(
                user_id=user.id,
                external_id=pl_in.external_id,
                name=pl_in.name.strip(),
                description=pl_in.description,
                owner_name=pl_in.owner_name,
                image_url=pl_in.image_url,
                track_count=len(pl_in.tracks),
                synced_at=now_naive,
            )
            db.add(existing)
            db.flush()
        else:
            existing.name = pl_in.name.strip()
            existing.description = pl_in.description
            existing.owner_name = pl_in.owner_name
            existing.image_url = pl_in.image_url
            existing.track_count = len(pl_in.tracks)
            existing.synced_at = now_naive
            db.execute(delete(PlaylistTrack).where(PlaylistTrack.playlist_id == existing.id))
            db.flush()

        for pos, item in enumerate(pl_in.tracks):
            db.add(
                PlaylistTrack(
                    playlist_id=existing.id,
                    position=pos,
                    track_external_id=item.external_id,
                    title=item.title.strip(),
                    artist=(item.artist or "Unknown Artist").strip(),
                    album=item.album,
                    duration_ms=item.duration_ms,
                    image_url=item.image_url,
                )
            )
            synced_tracks += 1

        synced_playlists += 1

    db.commit()
    return SyncPlaylistsResponse(
        synced_playlists=synced_playlists,
        synced_tracks=synced_tracks,
    )


@router.get("", response_model=PlaylistListResponse)
def list_playlists(db: DbSession, user: CurrentUser) -> PlaylistListResponse:
    playlists = db.scalars(
        select(Playlist)
        .options(selectinload(Playlist.items))
        .where(Playlist.user_id == user.id)
        .order_by(Playlist.synced_at.desc(), Playlist.id.desc())
    ).all()

    all_ext_ids = {item.track_external_id for pl in playlists for item in pl.items}
    status_map = _load_track_status_map(db, user.id, all_ext_ids)

    summaries: list[PlaylistSummaryOut] = []
    for pl in playlists:
        unique_ext_ids = {item.track_external_id for item in pl.items}
        saved_count = sum(1 for ext_id in unique_ext_ids if ext_id in status_map)
        translated_count = sum(
            1
            for ext_id in unique_ext_ids
            if ext_id in status_map and len(status_map[ext_id][1]) > 0
        )
        summaries.append(
            PlaylistSummaryOut(
                id=pl.id,
                external_id=pl.external_id,
                name=pl.name,
                description=pl.description,
                owner_name=pl.owner_name,
                image_url=pl.image_url,
                track_count=len(pl.items) or pl.track_count,
                saved_track_count=saved_count,
                translated_track_count=translated_count,
                synced_at=pl.synced_at,
            )
        )

    return PlaylistListResponse(items=summaries, total=len(summaries))


@router.get("/{playlist_id}", response_model=PlaylistDetailResponse)
def get_playlist_detail(
    playlist_id: int,
    db: DbSession,
    user: CurrentUser,
) -> PlaylistDetailResponse:
    pl = db.scalar(
        select(Playlist)
        .options(selectinload(Playlist.items))
        .where(Playlist.id == playlist_id, Playlist.user_id == user.id)
    )
    if pl is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy playlist.",
        )

    ext_ids = {item.track_external_id for item in pl.items}
    status_map = _load_track_status_map(db, user.id, ext_ids)

    ordered_items = sorted(pl.items, key=lambda x: x.position)
    tracks_out: list[PlaylistTrackOut] = []
    for item in ordered_items:
        match = status_map.get(item.track_external_id)
        tracks_out.append(
            PlaylistTrackOut(
                position=item.position,
                external_id=item.track_external_id,
                title=item.title,
                artist=item.artist,
                album=item.album,
                duration_ms=item.duration_ms,
                image_url=item.image_url,
                library_track_id=match[0] if match else None,
                available_languages=match[1] if match else [],
            )
        )

    saved_count = sum(1 for ext_id in ext_ids if ext_id in status_map)
    translated_count = sum(
        1 for ext_id in ext_ids if ext_id in status_map and len(status_map[ext_id][1]) > 0
    )

    return PlaylistDetailResponse(
        id=pl.id,
        external_id=pl.external_id,
        name=pl.name,
        description=pl.description,
        owner_name=pl.owner_name,
        image_url=pl.image_url,
        track_count=len(ordered_items) or pl.track_count,
        saved_track_count=saved_count,
        translated_track_count=translated_count,
        synced_at=pl.synced_at,
        tracks=tracks_out,
    )


class TranslatePlaylistTrackRequest(BaseModel):
    force_retranslate: bool = False


class TranslatePlaylistTrackResponse(BaseModel):
    status: Literal[
        "translated",
        "already_translated",
        "not_found",
        "instrumental",
        "rate_limited",
        "error",
    ]
    position: int
    external_id: str
    title: str
    artist: str
    track_id: int | None = None
    source_language: str | None = None
    lyric_source: str | None = None
    line_count: int = 0
    available_languages: list[str] = Field(default_factory=list)
    message: str


@router.post(
    "/{playlist_id}/tracks/{position}/translate",
    response_model=TranslatePlaylistTrackResponse,
)
def translate_playlist_track(
    playlist_id: int,
    position: int,
    db: DbSession,
    user: CurrentUser,
    payload: TranslatePlaylistTrackRequest | None = None,
) -> TranslatePlaylistTrackResponse:
    force_retranslate = payload.force_retranslate if payload else False

    pl = db.scalar(
        select(Playlist).where(Playlist.id == playlist_id, Playlist.user_id == user.id)
    )
    if pl is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy playlist.",
        )

    item = db.scalar(
        select(PlaylistTrack).where(
            PlaylistTrack.playlist_id == playlist_id,
            PlaylistTrack.position == position,
        )
    )
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy bài hát trong playlist.",
        )

    # 1. Check if this track already exists in MySQL with lyrics / translations
    existing_track = db.scalar(
        select(Track)
        .options(selectinload(Track.lyric_versions).selectinload(LyricVersion.translations))
        .where(Track.external_id == item.track_external_id)
    )
    existing_lv = (
        max(existing_track.lyric_versions, key=lambda lv: lv.id)
        if existing_track and existing_track.lyric_versions
        else None
    )
    existing_langs = (
        sorted({tr.target_language for tr in existing_lv.translations if tr.user_id == user.id})
        if existing_lv
        else []
    )
    if existing_track and existing_lv and existing_langs and not force_retranslate:
        line_count = (
            len(existing_lv.lines_json) if isinstance(existing_lv.lines_json, list) else 0
        )
        return TranslatePlaylistTrackResponse(
            status="already_translated",
            position=position,
            external_id=item.track_external_id,
            title=item.title,
            artist=item.artist,
            track_id=existing_track.id,
            lyric_source=existing_lv.source,
            line_count=line_count,
            available_languages=existing_langs,
            message="Bài hát này đã có bản dịch trong MySQL.",
        )

    # 2. Obtain lyrics (reuse stored LyricVersion if present, otherwise fetch via LRCLIB)
    if existing_lv and isinstance(existing_lv.lines_json, list) and existing_lv.lines_json:
        line_dicts = [
            {
                "id": str(row.get("id") or f"l{idx + 1:03d}"),
                "text": str(row.get("text") or ""),
            }
            for idx, row in enumerate(existing_lv.lines_json)
            if isinstance(row, dict) and str(row.get("text") or "").strip()
        ]
        source_lang = detect_source_language(line_dicts)
        targets = get_recommended_targets(source_lang)
        lyric_source = existing_lv.source
    else:
        try:
            fetched = fetch_lyrics_from_lrclib(
                title=item.title,
                artist=item.artist,
                album=item.album,
                duration_ms=item.duration_ms,
            )
        except LyricsInstrumentalError as exc:
            return TranslatePlaylistTrackResponse(
                status="instrumental",
                position=position,
                external_id=item.track_external_id,
                title=item.title,
                artist=item.artist,
                message=str(exc),
            )
        except LyricsNotFoundError as exc:
            return TranslatePlaylistTrackResponse(
                status="not_found",
                position=position,
                external_id=item.track_external_id,
                title=item.title,
                artist=item.artist,
                message=str(exc),
            )
        except LyricsFetchError as exc:
            return TranslatePlaylistTrackResponse(
                status="error",
                position=position,
                external_id=item.track_external_id,
                title=item.title,
                artist=item.artist,
                message=str(exc),
            )
        line_dicts = fetched.lines
        source_lang = fetched.source_language
        targets = fetched.recommended_targets
        lyric_source = fetched.lyric_source

    track, lyric_version = resolve_track_and_lyric_version(
        db,
        source="spotify",
        external_id=item.track_external_id,
        title=item.title,
        artist=item.artist,
        duration_ms=item.duration_ms,
        lyric_source=lyric_source,
        lines=line_dicts,
    )

    # 3. Translate missing recommended targets sequentially (controlled by global RPM pacer)
    provider = create_ai_provider()
    missing_targets: list[TargetLanguage] = []
    if force_retranslate:
        missing_targets = list(targets)
    else:
        for target in targets:
            found = db.scalar(
                select(Translation)
                .options(selectinload(Translation.lines))
                .where(
                    Translation.user_id == user.id,
                    Translation.lyric_version_id == lyric_version.id,
                    Translation.target_language == target,
                )
                .order_by(Translation.updated_at.desc())
            )
            if found is None or len(found.lines) != len(line_dicts):
                missing_targets.append(target)

    try:
        for target in missing_targets:
            get_or_create_translation(
                db,
                user=user,
                lyric_version=lyric_version,
                target_language=target,
                source_language=source_lang,
                lines=line_dicts,
                provider=provider,
                force_retranslate=force_retranslate,
            )
    except AIRateLimitError as exc:
        return TranslatePlaylistTrackResponse(
            status="rate_limited",
            position=position,
            external_id=item.track_external_id,
            title=item.title,
            artist=item.artist,
            track_id=track.id,
            source_language=source_lang,
            lyric_source=lyric_source,
            line_count=len(line_dicts),
            message=str(exc),
        )
    except AITranslationError as exc:
        return TranslatePlaylistTrackResponse(
            status="error",
            position=position,
            external_id=item.track_external_id,
            title=item.title,
            artist=item.artist,
            track_id=track.id,
            source_language=source_lang,
            lyric_source=lyric_source,
            line_count=len(line_dicts),
            message=str(exc),
        )

    final_langs = sorted(
        db.scalars(
            select(Translation.target_language)
            .where(
                Translation.user_id == user.id,
                Translation.lyric_version_id == lyric_version.id,
            )
            .distinct()
        ).all()
    )

    return TranslatePlaylistTrackResponse(
        status="translated",
        position=position,
        external_id=item.track_external_id,
        title=item.title,
        artist=item.artist,
        track_id=track.id,
        source_language=source_lang,
        lyric_source=lyric_source,
        line_count=len(line_dicts),
        available_languages=final_langs,
        message=f"Đã lấy {len(line_dicts)} câu lời ({lyric_source}) và dịch xong!",
    )


@router.delete("/{playlist_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_playlist(
    playlist_id: int,
    db: DbSession,
    user: CurrentUser,
) -> None:
    pl = db.scalar(
        select(Playlist).where(Playlist.id == playlist_id, Playlist.user_id == user.id)
    )
    if pl is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy playlist.",
        )
    db.delete(pl)
    db.commit()
