import hashlib
import json
import re
import threading
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from spotify_translate_ai import (
    PROMPT_VERSION,
    LyricInputLine,
    TranslationRequest,
    translate_lyrics,
)
from spotify_translate_ai.providers import TranslationProvider
from spotify_translate_db import (
    LyricVersion,
    Track,
    Translation,
    TranslationLine,
    User,
)

_inflight_guard = threading.Lock()
_inflight_locks: dict[tuple[int, int, str, str, str], threading.Lock] = {}


def _get_cache_lock(key: tuple[int, int, str, str, str]) -> threading.Lock:
    with _inflight_guard:
        lock = _inflight_locks.get(key)
        if lock is None:
            lock = threading.Lock()
            _inflight_locks[key] = lock
        return lock


def compute_lyrics_hash(lines: list[dict[str, str]]) -> str:
    canonical = [{"id": item["id"].strip(), "text": item["text"].strip()} for item in lines]
    payload = "v1:" + json.dumps(canonical, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def resolve_track_and_lyric_version(
    db: Session,
    *,
    source: str,
    external_id: str,
    title: str,
    artist: str,
    duration_ms: int | None,
    lyric_source: str,
    lines: list[dict[str, str]],
) -> tuple[Track, LyricVersion]:
    track = db.scalar(
        select(Track).where(Track.source == source, Track.external_id == external_id)
    )
    if track is None:
        track = Track(
            source=source,
            external_id=external_id,
            title=title[:255],
            artist=artist[:255],
            duration_ms=duration_ms,
        )
        db.add(track)
        try:
            db.flush()
        except IntegrityError:
            db.rollback()
            track = db.scalar(
                select(Track).where(Track.source == source, Track.external_id == external_id)
            )
            assert track is not None

    content_hash = compute_lyrics_hash(lines)
    lyric_version = db.scalar(
        select(LyricVersion).where(
            LyricVersion.track_id == track.id,
            LyricVersion.content_hash == content_hash,
        )
    )
    if lyric_version is None:
        lyric_version = LyricVersion(
            track_id=track.id,
            source=lyric_source[:64],
            content_hash=content_hash,
            lines_json=lines,
        )
        db.add(lyric_version)
        try:
            db.flush()
        except IntegrityError:
            db.rollback()
            lyric_version = db.scalar(
                select(LyricVersion).where(
                    LyricVersion.track_id == track.id,
                    LyricVersion.content_hash == content_hash,
                )
            )
            assert lyric_version is not None

    db.commit()
    db.refresh(track)
    db.refresh(lyric_version)
    return track, lyric_version


@dataclass
class TranslationBundle:
    translation: Translation
    lines: list[TranslationLine]
    cached: bool


def _load_existing_translation(
    db: Session,
    *,
    user_id: int,
    lyric_version_id: int,
    target_language: str,
    model: str | None = None,
    prompt_version: str | None = None,
) -> Translation | None:
    stmt = (
        select(Translation)
        .options(selectinload(Translation.lines))
        .where(
            Translation.user_id == user_id,
            Translation.lyric_version_id == lyric_version_id,
            Translation.target_language == target_language,
        )
    )
    if model is not None:
        stmt = stmt.where(Translation.model == model)
    if prompt_version is not None:
        stmt = stmt.where(Translation.prompt_version == prompt_version)
    return db.scalar(stmt.order_by(Translation.updated_at.desc()))


def _sort_lines_by_input(
    lines: list[TranslationLine], expected_ids: list[str]
) -> list[TranslationLine]:
    order = {line_id: idx for idx, line_id in enumerate(expected_ids)}
    return sorted(lines, key=lambda row: order.get(row.line_id, len(expected_ids)))


_NORM_PUNCT_RE = re.compile(r"[^\w\s]", re.UNICODE)
_NORM_SPACE_RE = re.compile(r"\s+")


def _normalize_line_text(text: str) -> str:
    cleaned = _NORM_PUNCT_RE.sub("", text.strip().lower())
    return _NORM_SPACE_RE.sub(" ", cleaned).strip()


def find_cross_version_translation(
    db: Session,
    *,
    user_id: int,
    track_id: int,
    target_language: str,
    model: str,
    lines: list[dict[str, str]],
    target_lyric_version: LyricVersion | None = None,
    min_match_ratio: float = 0.80,
) -> TranslationBundle | None:
    """Reuse an existing translation from another LyricVersion of the same Track."""
    if not lines:
        return None

    candidates = db.scalars(
        select(Translation)
        .join(LyricVersion, Translation.lyric_version_id == LyricVersion.id)
        .options(
            selectinload(Translation.lines),
            selectinload(Translation.lyric_version),
        )
        .where(
            LyricVersion.track_id == track_id,
            Translation.user_id == user_id,
            Translation.target_language == target_language,
        )
        .order_by(Translation.updated_at.desc())
    ).all()

    for candidate in candidates:
        if (
            target_lyric_version is not None
            and candidate.lyric_version_id == target_lyric_version.id
        ):
            continue
        raw_lines = candidate.lyric_version.lines_json
        if not isinstance(raw_lines, list):
            continue

        translated_by_id = {
            row.line_id: (row.translated_text, row.is_manual_edit)
            for row in candidate.lines
        }
        norm_map: dict[str, tuple[str, bool]] = {}
        for idx, raw in enumerate(raw_lines):
            if not isinstance(raw, dict):
                continue
            src_id = str(raw.get("id") or f"l{idx + 1:03d}")
            src_text = str(raw.get("text") or "")
            norm = _normalize_line_text(src_text)
            if norm and src_id in translated_by_id and norm not in norm_map:
                norm_map[norm] = translated_by_id[src_id]

        if not norm_map:
            continue

        matched = 0
        mapped_rows: list[tuple[str, str, bool]] = []
        for item in lines:
            norm = _normalize_line_text(item["text"])
            hit = norm_map.get(norm)
            if hit is not None:
                matched += 1
                mapped_rows.append((item["id"], hit[0], hit[1]))
            else:
                mapped_rows.append((item["id"], "", False))

        if matched / len(lines) < min_match_ratio:
            continue

        # Persist onto the target LyricVersion if provided (so future hits are exact-hash!)
        if target_lyric_version is not None:
            existing_target = _load_existing_translation(
                db,
                user_id=user_id,
                lyric_version_id=target_lyric_version.id,
                target_language=target_language,
                model=model,
                prompt_version=candidate.prompt_version,
            )
            if existing_target is None:
                new_tr = Translation(
                    user_id=user_id,
                    lyric_version_id=target_lyric_version.id,
                    target_language=target_language,
                    model=model,
                    prompt_version=candidate.prompt_version,
                    status="completed",
                )
                db.add(new_tr)
                db.flush()
                new_rows = [
                    TranslationLine(
                        translation_id=new_tr.id,
                        line_id=line_id,
                        translated_text=tr_text,
                        is_manual_edit=is_manual,
                    )
                    for line_id, tr_text, is_manual in mapped_rows
                ]
                db.add_all(new_rows)
                db.commit()
                db.refresh(new_tr)
                return TranslationBundle(
                    translation=new_tr,
                    lines=new_rows,
                    cached=True,
                )

        ephemeral_rows = [
            TranslationLine(
                translation_id=candidate.id,
                line_id=line_id,
                translated_text=tr_text,
                is_manual_edit=is_manual,
            )
            for line_id, tr_text, is_manual in mapped_rows
        ]
        return TranslationBundle(
            translation=candidate,
            lines=ephemeral_rows,
            cached=True,
        )

    return None


def get_or_create_translation(
    db: Session,
    *,
    user: User,
    lyric_version: LyricVersion,
    target_language: str,
    source_language: str | None,
    lines: list[dict[str, str]],
    provider: TranslationProvider,
    force_retranslate: bool = False,
) -> TranslationBundle:
    model = provider.model
    prompt_version = PROMPT_VERSION
    expected_ids = [item["id"] for item in lines]
    cache_key = (user.id, lyric_version.id, target_language, model, prompt_version)

    with _get_cache_lock(cache_key):
        existing = _load_existing_translation(
            db,
            user_id=user.id,
            lyric_version_id=lyric_version.id,
            target_language=target_language,
        )
        if existing is not None and not force_retranslate and len(existing.lines) == len(lines):
            return TranslationBundle(
                translation=existing,
                lines=_sort_lines_by_input(existing.lines, expected_ids),
                cached=True,
            )

        ai_request = TranslationRequest(
            target_language=target_language,  # type: ignore[arg-type]
            source_language=source_language,
            lines=[LyricInputLine(id=item["id"], text=item["text"]) for item in lines],
        )
        ai_response = translate_lyrics(ai_request, provider)
        actual_model = str(getattr(provider, "last_used_model", None) or model)

        if existing is None:
            translation = Translation(
                user_id=user.id,
                lyric_version_id=lyric_version.id,
                target_language=target_language,
                model=actual_model,
                prompt_version=prompt_version,
                status="completed",
            )
            db.add(translation)
            db.flush()

            new_rows = [
                TranslationLine(
                    translation_id=translation.id,
                    line_id=item.id,
                    translated_text=item.translation,
                    is_manual_edit=False,
                )
                for item in ai_response.lines
            ]
            db.add_all(new_rows)
            db.commit()
            db.refresh(translation)
            return TranslationBundle(
                translation=translation,
                lines=_sort_lines_by_input(new_rows, expected_ids),
                cached=False,
            )

        # Preserve manual edits when force-retranslating
        existing_by_id = {row.line_id: row for row in existing.lines}
        for item in ai_response.lines:
            row = existing_by_id.get(item.id)
            if row is None:
                db.add(
                    TranslationLine(
                        translation_id=existing.id,
                        line_id=item.id,
                        translated_text=item.translation,
                        is_manual_edit=False,
                    )
                )
            elif not row.is_manual_edit:
                row.translated_text = item.translation

        existing.model = actual_model
        existing.status = "completed"
        db.commit()
        refreshed = _load_existing_translation(
            db,
            user_id=user.id,
            lyric_version_id=lyric_version.id,
            target_language=target_language,
        )
        assert refreshed is not None
        return TranslationBundle(
            translation=refreshed,
            lines=_sort_lines_by_input(refreshed.lines, expected_ids),
            cached=False,
        )
