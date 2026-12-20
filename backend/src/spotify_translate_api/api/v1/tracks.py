from datetime import datetime
from typing import Annotated, Any, Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from spotify_translate_ai.schemas import TargetLanguage
from spotify_translate_api.modules.auth import get_current_user
from spotify_translate_api.modules.translations.service import resolve_track_and_lyric_version
from spotify_translate_db import (
    LyricVersion,
    Track,
    Translation,
    User,
    get_db,
)

router = APIRouter(prefix="/api/v1/tracks", tags=["tracks"])

DbSession = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]


class TrackTranslationBadge(BaseModel):
    id: int
    target_language: str
    model: str
    prompt_version: str
    manual_edit_count: int
    updated_at: datetime


class TrackLibraryItem(BaseModel):
    id: int
    source: str
    external_id: str
    title: str
    artist: str
    duration_ms: int | None
    lyric_version_id: int | None
    line_count: int
    available_languages: list[str]
    translations: list[TrackTranslationBadge]
    created_at: datetime


class LibraryStats(BaseModel):
    total_tracks: int
    translated_tracks: int
    untranslated_tracks: int
    total_translations: int


class TrackLibraryResponse(BaseModel):
    items: list[TrackLibraryItem]
    total: int
    page: int
    page_size: int
    stats: LibraryStats


class OriginalLyricLineOut(BaseModel):
    id: str
    text: str


class TrackTranslationLineOut(BaseModel):
    id: str
    translation: str
    is_manual_edit: bool
    updated_at: datetime


class TrackTranslationDetailOut(BaseModel):
    id: int
    target_language: str
    model: str
    prompt_version: str
    updated_at: datetime
    lines: list[TrackTranslationLineOut]


class TrackDetailResponse(BaseModel):
    id: int
    source: str
    external_id: str
    title: str
    artist: str
    duration_ms: int | None
    created_at: datetime
    lyric_version_id: int | None
    lyric_source: str | None
    lines: list[OriginalLyricLineOut]
    translations: list[TrackTranslationDetailOut]


class CreateTrackLineInput(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    text: str = Field(min_length=1)


class CreateTrackRequest(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    artist: str = Field(default="Unknown Artist", max_length=255)
    external_id: str | None = Field(default=None, max_length=191)
    source: str = Field(default="manual", max_length=32)
    duration_ms: int | None = None
    lyric_source: str = Field(default="web-manual", max_length=64)
    lines: list[CreateTrackLineInput] = Field(min_length=1, max_length=300)


def _latest_lyric_version(track: Track) -> LyricVersion | None:
    if not track.lyric_versions:
        return None
    return max(track.lyric_versions, key=lambda lv: lv.id)


def _extract_lines(raw_lines: Any) -> list[OriginalLyricLineOut]:
    if not isinstance(raw_lines, list):
        return []
    result: list[OriginalLyricLineOut] = []
    for idx, item in enumerate(raw_lines):
        if isinstance(item, dict):
            line_id = str(item.get("id") or f"l{idx + 1:03d}")
            text = str(item.get("text") or "")
            result.append(OriginalLyricLineOut(id=line_id, text=text))
    return result


def _build_track_detail(track: Track, user_id: int) -> TrackDetailResponse:
    latest_lv = _latest_lyric_version(track)
    lines = _extract_lines(latest_lv.lines_json) if latest_lv else []
    line_order = {line.id: idx for idx, line in enumerate(lines)}

    user_translations: list[TrackTranslationDetailOut] = []
    if latest_lv:
        for tr in latest_lv.translations:
            if tr.user_id != user_id:
                continue
            sorted_lines = sorted(
                tr.lines, key=lambda row: line_order.get(row.line_id, len(lines))
            )
            user_translations.append(
                TrackTranslationDetailOut(
                    id=tr.id,
                    target_language=tr.target_language,
                    model=tr.model,
                    prompt_version=tr.prompt_version,
                    updated_at=tr.updated_at,
                    lines=[
                        TrackTranslationLineOut(
                            id=row.line_id,
                            translation=row.translated_text,
                            is_manual_edit=row.is_manual_edit,
                            updated_at=row.updated_at,
                        )
                        for row in sorted_lines
                    ],
                )
            )
        user_translations.sort(key=lambda item: item.target_language)

    return TrackDetailResponse(
        id=track.id,
        source=track.source,
        external_id=track.external_id,
        title=track.title,
        artist=track.artist,
        duration_ms=track.duration_ms,
        created_at=track.created_at,
        lyric_version_id=latest_lv.id if latest_lv else None,
        lyric_source=latest_lv.source if latest_lv else None,
        lines=lines,
        translations=user_translations,
    )


@router.get("", response_model=TrackLibraryResponse)
def list_tracks(
    db: DbSession,
    user: CurrentUser,
    q: Annotated[str | None, Query()] = None,
    filter_status: Annotated[
        Literal["all", "translated", "untranslated"], Query(alias="status")
    ] = "all",
    target_language: Annotated[TargetLanguage | None, Query()] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 30,
) -> TrackLibraryResponse:
    # Compute global library stats
    total_tracks = db.scalar(select(func.count(Track.id))) or 0
    total_translations = (
        db.scalar(select(func.count(Translation.id)).where(Translation.user_id == user.id)) or 0
    )
    translated_track_ids_subq = (
        select(LyricVersion.track_id)
        .join(Translation, Translation.lyric_version_id == LyricVersion.id)
        .where(Translation.user_id == user.id)
        .distinct()
    )
    translated_tracks = (
        db.scalar(select(func.count()).select_from(translated_track_ids_subq.subquery())) or 0
    )

    stmt = select(Track).options(
        selectinload(Track.lyric_versions)
        .selectinload(LyricVersion.translations)
        .selectinload(Translation.lines)
    )
    if q and q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Track.title.ilike(like), Track.artist.ilike(like)))

    all_matching_tracks = db.scalars(stmt.order_by(Track.id.desc())).all()

    filtered_items: list[TrackLibraryItem] = []
    for track in all_matching_tracks:
        latest_lv = _latest_lyric_version(track)
        lines = _extract_lines(latest_lv.lines_json) if latest_lv else []
        user_trs = (
            [tr for tr in latest_lv.translations if tr.user_id == user.id] if latest_lv else []
        )
        langs = sorted({tr.target_language for tr in user_trs})

        if filter_status == "translated" and not langs:
            continue
        if filter_status == "untranslated" and langs:
            continue
        if target_language and target_language not in langs:
            continue

        badges = [
            TrackTranslationBadge(
                id=tr.id,
                target_language=tr.target_language,
                model=tr.model,
                prompt_version=tr.prompt_version,
                manual_edit_count=sum(1 for row in tr.lines if row.is_manual_edit),
                updated_at=tr.updated_at,
            )
            for tr in sorted(user_trs, key=lambda item: item.target_language)
        ]

        filtered_items.append(
            TrackLibraryItem(
                id=track.id,
                source=track.source,
                external_id=track.external_id,
                title=track.title,
                artist=track.artist,
                duration_ms=track.duration_ms,
                lyric_version_id=latest_lv.id if latest_lv else None,
                line_count=len(lines),
                available_languages=langs,
                translations=badges,
                created_at=track.created_at,
            )
        )

    total_filtered = len(filtered_items)
    start = (page - 1) * page_size
    paged = filtered_items[start : start + page_size]

    return TrackLibraryResponse(
        items=paged,
        total=total_filtered,
        page=page,
        page_size=page_size,
        stats=LibraryStats(
            total_tracks=total_tracks,
            translated_tracks=translated_tracks,
            untranslated_tracks=max(0, total_tracks - translated_tracks),
            total_translations=total_translations,
        ),
    )


@router.get("/{track_id}", response_model=TrackDetailResponse)
def get_track_detail(
    track_id: int,
    db: DbSession,
    user: CurrentUser,
) -> TrackDetailResponse:
    track = db.scalar(
        select(Track)
        .options(
            selectinload(Track.lyric_versions)
            .selectinload(LyricVersion.translations)
            .selectinload(Translation.lines)
        )
        .where(Track.id == track_id)
    )
    if track is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Không tìm thấy bài hát.")
    return _build_track_detail(track, user.id)


@router.post("", response_model=TrackDetailResponse, status_code=status.HTTP_201_CREATED)
def create_track(
    payload: CreateTrackRequest,
    db: DbSession,
    user: CurrentUser,
) -> TrackDetailResponse:
    external_id = (payload.external_id or "").strip() or f"manual:{uuid4().hex[:12]}"
    line_dicts = [{"id": line.id, "text": line.text} for line in payload.lines]

    track, _lv = resolve_track_and_lyric_version(
        db,
        source=payload.source,
        external_id=external_id,
        title=payload.title.strip(),
        artist=payload.artist.strip() or "Unknown Artist",
        duration_ms=payload.duration_ms,
        lyric_source=payload.lyric_source,
        lines=line_dicts,
    )

    loaded = db.scalar(
        select(Track)
        .options(
            selectinload(Track.lyric_versions)
            .selectinload(LyricVersion.translations)
            .selectinload(Translation.lines)
        )
        .where(Track.id == track.id)
    )
    assert loaded is not None
    return _build_track_detail(loaded, user.id)


@router.delete("/{track_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_track(
    track_id: int,
    db: DbSession,
    _user: CurrentUser,
) -> None:
    track = db.get(Track, track_id)
    if track is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Không tìm thấy bài hát.")
    db.delete(track)
    db.commit()
