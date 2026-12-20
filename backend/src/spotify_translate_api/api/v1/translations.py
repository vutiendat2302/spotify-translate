from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from spotify_translate_ai import LyricInputLine, TranslationRequest, translate_lyrics
from spotify_translate_ai.providers import AIRateLimitError, AITranslationError
from spotify_translate_ai.schemas import TargetLanguage
from spotify_translate_api.integrations.ai_client import create_ai_provider
from spotify_translate_api.modules.auth import get_current_user
from spotify_translate_api.modules.translations.service import (
    TranslationBundle,
    compute_lyrics_hash,
    find_cross_version_translation,
    get_or_create_translation,
    resolve_track_and_lyric_version,
)
from spotify_translate_db import (
    LyricVersion,
    Track,
    Translation,
    User,
    get_db,
)

router = APIRouter(prefix="/api/v1/translations", tags=["translations"])


class TrackPayload(BaseModel):
    source: str = Field(default="spotify", max_length=32)
    external_id: str = Field(min_length=1, max_length=191)
    title: str = Field(min_length=1, max_length=255)
    artist: str = Field(default="Unknown Artist", max_length=255)
    duration_ms: int | None = None


class LyricLinePayload(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    text: str


class CreateTranslationRequest(BaseModel):
    track: TrackPayload
    lyric_source: str = Field(default="spotify-dom", max_length=64)
    source_language: str | None = None
    target_language: TargetLanguage
    lines: list[LyricLinePayload] = Field(min_length=1, max_length=300)
    force_retranslate: bool = False


class BatchTranslationRequest(BaseModel):
    track: TrackPayload
    lyric_source: str = Field(default="spotify-dom", max_length=64)
    source_language: str | None = None
    target_languages: list[TargetLanguage] = Field(min_length=1, max_length=3)
    lines: list[LyricLinePayload] = Field(min_length=1, max_length=300)
    force_retranslate: bool = False
    cache_only: bool = False


class TranslatedLineOut(BaseModel):
    id: str
    translation: str
    is_manual_edit: bool


class TranslationOut(BaseModel):
    id: int
    track_id: int
    lyric_version_id: int
    target_language: str
    model: str
    prompt_version: str
    cached: bool
    lines: list[TranslatedLineOut]


class BatchTranslationOut(BaseModel):
    track_id: int | None = None
    lyric_version_id: int | None = None
    translations: dict[str, TranslationOut]


class PatchLineEdit(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    translation: str


class PatchTranslationRequest(BaseModel):
    lines: list[PatchLineEdit] = Field(min_length=1, max_length=300)


class TranslationSummaryOut(BaseModel):
    id: int
    track_title: str
    track_artist: str
    track_external_id: str
    target_language: str
    model: str
    prompt_version: str
    line_count: int


class TranslationListOut(BaseModel):
    items: list[TranslationSummaryOut]
    total: int
    page: int
    page_size: int


def _bundle_to_out(bundle: TranslationBundle, track_id: int) -> TranslationOut:
    return TranslationOut(
        id=bundle.translation.id,
        track_id=track_id,
        lyric_version_id=bundle.translation.lyric_version_id,
        target_language=bundle.translation.target_language,
        model=bundle.translation.model,
        prompt_version=bundle.translation.prompt_version,
        cached=bundle.cached,
        lines=[
            TranslatedLineOut(
                id=row.line_id,
                translation=row.translated_text,
                is_manual_edit=row.is_manual_edit,
            )
            for row in bundle.lines
        ],
    )


DbSession = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]


@router.post("", response_model=TranslationOut)
def create_or_get_translation(
    payload: CreateTranslationRequest,
    db: DbSession,
    user: CurrentUser,
) -> TranslationOut:
    line_dicts = [{"id": line.id, "text": line.text} for line in payload.lines]
    track, lyric_version = resolve_track_and_lyric_version(
        db,
        source=payload.track.source,
        external_id=payload.track.external_id,
        title=payload.track.title,
        artist=payload.track.artist,
        duration_ms=payload.track.duration_ms,
        lyric_source=payload.lyric_source,
        lines=line_dicts,
    )

    provider = create_ai_provider()
    try:
        bundle = get_or_create_translation(
            db,
            user=user,
            lyric_version=lyric_version,
            target_language=payload.target_language,
            source_language=payload.source_language,
            lines=line_dicts,
            provider=provider,
            force_retranslate=payload.force_retranslate,
        )
    except AIRateLimitError as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=str(exc)
        ) from exc
    except AITranslationError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    return _bundle_to_out(bundle, track.id)


@router.post("/batch", response_model=BatchTranslationOut)
def batch_create_or_get_translations(
    payload: BatchTranslationRequest,
    db: DbSession,
    user: CurrentUser,
) -> BatchTranslationOut:
    line_dicts = [{"id": line.id, "text": line.text} for line in payload.lines]
    unique_targets = list(dict.fromkeys(payload.target_languages))
    provider = create_ai_provider()

    if payload.cache_only:
        track = db.scalar(
            select(Track).where(
                Track.source == payload.track.source,
                Track.external_id == payload.track.external_id,
            )
        )
        if track is None:
            return BatchTranslationOut(track_id=None, lyric_version_id=None, translations={})

        content_hash = compute_lyrics_hash(line_dicts)
        lyric_version = db.scalar(
            select(LyricVersion).where(
                LyricVersion.track_id == track.id,
                LyricVersion.content_hash == content_hash,
            )
        )

        cached_only: dict[str, TranslationOut] = {}
        for target in unique_targets:
            existing = None
            if lyric_version is not None:
                existing = db.scalar(
                    select(Translation)
                    .options(selectinload(Translation.lines))
                    .where(
                        Translation.user_id == user.id,
                        Translation.lyric_version_id == lyric_version.id,
                        Translation.target_language == target,
                    )
                    .order_by(Translation.updated_at.desc())
                )
            if (
                existing is not None
                and lyric_version is not None
                and len(existing.lines) == len(line_dicts)
            ):
                bundle = get_or_create_translation(
                    db,
                    user=user,
                    lyric_version=lyric_version,
                    target_language=target,
                    source_language=payload.source_language,
                    lines=line_dicts,
                    provider=provider,
                    force_retranslate=False,
                )
                cached_only[target] = _bundle_to_out(bundle, track.id)
            else:
                reused = find_cross_version_translation(
                    db,
                    user_id=user.id,
                    track_id=track.id,
                    target_language=target,
                    model=provider.model,
                    lines=line_dicts,
                )
                if reused is not None:
                    cached_only[target] = _bundle_to_out(reused, track.id)

        return BatchTranslationOut(
            track_id=track.id,
            lyric_version_id=lyric_version.id if lyric_version else None,
            translations=cached_only,
        )

    track, lyric_version = resolve_track_and_lyric_version(
        db,
        source=payload.track.source,
        external_id=payload.track.external_id,
        title=payload.track.title,
        artist=payload.track.artist,
        duration_ms=payload.track.duration_ms,
        lyric_source=payload.lyric_source,
        lines=line_dicts,
    )

    class _PrecomputedProvider:
        def __init__(self, model: str, responses: dict[str, object]) -> None:
            self.model = model
            self._responses = responses

        def translate(self, request: TranslationRequest):
            return self._responses[request.target_language]

    # 1. Pre-check DB cache on the request session to find which targets actually need AI
    missing_targets: list[TargetLanguage] = []
    cached_results: dict[str, TranslationOut] = {}

    if not payload.force_retranslate:
        for target in unique_targets:
            existing = db.scalar(
                select(Translation)
                .options(selectinload(Translation.lines))
                .where(
                    Translation.user_id == user.id,
                    Translation.lyric_version_id == lyric_version.id,
                    Translation.target_language == target,
                )
                .order_by(Translation.updated_at.desc())
            )
            if existing is not None and len(existing.lines) == len(line_dicts):
                bundle = get_or_create_translation(
                    db,
                    user=user,
                    lyric_version=lyric_version,
                    target_language=target,
                    source_language=payload.source_language,
                    lines=line_dicts,
                    provider=provider,
                    force_retranslate=False,
                )
                cached_results[target] = _bundle_to_out(bundle, track.id)
            else:
                reused = find_cross_version_translation(
                    db,
                    user_id=user.id,
                    track_id=track.id,
                    target_language=target,
                    model=provider.model,
                    lines=line_dicts,
                    target_lyric_version=lyric_version,
                )
                if reused is not None:
                    cached_results[target] = _bundle_to_out(reused, track.id)
                else:
                    missing_targets.append(target)
    else:
        missing_targets = list(unique_targets)

    # 2. Execute missing AI calls sequentially through the RPM pacer to prevent bursts
    ai_responses: dict[str, object] = {}
    models_used: dict[str, str] = {}
    try:
        for target in missing_targets:
            ai_req = TranslationRequest(
                target_language=target,
                source_language=payload.source_language,
                lines=[LyricInputLine(id=item["id"], text=item["text"]) for item in line_dicts],
            )
            ai_responses[target] = translate_lyrics(ai_req, provider)
            models_used[target] = str(
                getattr(provider, "last_used_model", None) or provider.model
            )
    except AIRateLimitError as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=str(exc)
        ) from exc
    except AITranslationError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    # 3. Persist AI results cleanly on the single request DB session
    results: dict[str, TranslationOut] = dict(cached_results)
    if missing_targets:
        for target in missing_targets:
            precomputed = _PrecomputedProvider(
                models_used.get(target, provider.model), ai_responses
            )
            bundle = get_or_create_translation(
                db,
                user=user,
                lyric_version=lyric_version,
                target_language=target,
                source_language=payload.source_language,
                lines=line_dicts,
                provider=precomputed,  # type: ignore[arg-type]
                force_retranslate=payload.force_retranslate,
            )
            results[target] = _bundle_to_out(bundle, track.id)

    return BatchTranslationOut(
        track_id=track.id,
        lyric_version_id=lyric_version.id,
        translations=results,
    )


@router.get("", response_model=TranslationListOut)
def list_translations(
    db: DbSession,
    user: CurrentUser,
    q: Annotated[str | None, Query()] = None,
    target_language: Annotated[TargetLanguage | None, Query()] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> TranslationListOut:
    base_stmt = (
        select(Translation)
        .join(LyricVersion, Translation.lyric_version_id == LyricVersion.id)
        .join(Track, LyricVersion.track_id == Track.id)
        .where(Translation.user_id == user.id)
    )
    if target_language:
        base_stmt = base_stmt.where(Translation.target_language == target_language)
    if q:
        like = f"%{q.strip()}%"
        base_stmt = base_stmt.where(or_(Track.title.ilike(like), Track.artist.ilike(like)))

    total = db.scalar(select(func.count()).select_from(base_stmt.subquery())) or 0
    rows = db.scalars(
        base_stmt.options(
            selectinload(Translation.lines),
            selectinload(Translation.lyric_version).selectinload(LyricVersion.track),
        )
        .order_by(Translation.updated_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    items = [
        TranslationSummaryOut(
            id=row.id,
            track_title=row.lyric_version.track.title,
            track_artist=row.lyric_version.track.artist,
            track_external_id=row.lyric_version.track.external_id,
            target_language=row.target_language,
            model=row.model,
            prompt_version=row.prompt_version,
            line_count=len(row.lines),
        )
        for row in rows
    ]
    return TranslationListOut(items=items, total=total, page=page, page_size=page_size)


@router.patch("/{translation_id}", response_model=TranslationOut)
def patch_translation_lines(
    translation_id: int,
    payload: PatchTranslationRequest,
    db: DbSession,
    user: CurrentUser,
) -> TranslationOut:
    row = db.scalar(
        select(Translation)
        .options(selectinload(Translation.lines), selectinload(Translation.lyric_version))
        .where(Translation.id == translation_id, Translation.user_id == user.id)
    )
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Translation not found.")

    lines_by_id = {item.line_id: item for item in row.lines}
    for edit in payload.lines:
        target_line = lines_by_id.get(edit.id)
        if target_line is not None:
            target_line.translated_text = edit.translation
            target_line.is_manual_edit = True

    db.commit()
    db.refresh(row)
    return TranslationOut(
        id=row.id,
        track_id=row.lyric_version.track_id,
        lyric_version_id=row.lyric_version_id,
        target_language=row.target_language,
        model=row.model,
        prompt_version=row.prompt_version,
        cached=True,
        lines=[
            TranslatedLineOut(
                id=line.line_id,
                translation=line.translated_text,
                is_manual_edit=line.is_manual_edit,
            )
            for line in row.lines
        ],
    )


@router.delete("/{translation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_translation(
    translation_id: int,
    db: DbSession,
    user: CurrentUser,
) -> None:
    row = db.scalar(
        select(Translation).where(
            Translation.id == translation_id, Translation.user_id == user.id
        )
    )
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Translation not found.")
    db.delete(row)
    db.commit()
