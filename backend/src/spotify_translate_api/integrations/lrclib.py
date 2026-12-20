import re
from dataclasses import dataclass
from typing import Any, Literal

import httpx

from spotify_translate_ai.schemas import TargetLanguage

DetectedLang = Literal["vi", "en", "zh", "other"]

LRCLIB_BASE_URL = "https://lrclib.net"
LRCLIB_USER_AGENT = "spotify-translate/0.1.0 (https://spotify.vtdat.com)"
MAX_LYRIC_LINES = 300

_LRC_TAG_RE = re.compile(r"\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]")
_LRC_META_RE = re.compile(r"^\[(ti|ar|al|by|offset|length|re|ve|au|la):.*\]$", re.IGNORECASE)
_NOISE_SUFFIX_RE = re.compile(
    r"\s*(\([^)]*(feat\.?|ft\.?|remaster|live|version|radio|edit|acoustic|mix|ost|official)[^)]*\)"
    r"|\[[^\]]*\]"
    r"|\s+-\s+(remaster|live|single|radio|acoustic|version|edit).*)$",
    re.IGNORECASE,
)
_HAN_RE = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]")
_VIET_RE = re.compile(
    r"[ăâđêôơưĂÂĐÊÔƠƯàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ"
    r"ÀÁẢÃẠẰẮẲẴẶẦẤẨẪẬÈÉẺẼẸỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌỒỐỔỖỘỜỚỞỠỢÙÚỦŨỤỪỨỬỮỰỲÝỶỸỴ]"
)
_LATIN_RE = re.compile(r"[a-zA-Z]")


class LyricsNotFoundError(Exception):
    """Raised when no lyrics exist for the requested track."""


class LyricsInstrumentalError(Exception):
    """Raised when the track is marked instrumental on LRCLIB."""


class LyricsFetchError(Exception):
    """Raised when the upstream LRCLIB request fails."""


@dataclass
class FetchedLyrics:
    lyric_source: str
    lines: list[dict[str, str]]
    source_language: DetectedLang
    recommended_targets: list[TargetLanguage]


def detect_source_language(lines: list[dict[str, str]]) -> DetectedLang:
    joined = " ".join(item.get("text", "") for item in lines).strip()
    if not joined:
        return "other"

    han = len(_HAN_RE.findall(joined))
    viet = len(_VIET_RE.findall(joined))
    latin = len(_LATIN_RE.findall(joined))
    total = han + viet + latin
    if total == 0:
        return "other"

    if han >= 3 and han / total >= 0.25:
        return "zh"
    if viet >= 2 and (viet + latin) > 0 and viet / (viet + latin) >= 0.04:
        return "vi"
    if latin >= 3 and latin / total >= 0.5:
        return "en"
    return "other"


def get_recommended_targets(source_lang: DetectedLang) -> list[TargetLanguage]:
    if source_lang == "vi":
        return ["en", "zh"]
    if source_lang == "en":
        return ["vi", "zh"]
    if source_lang == "zh":
        return ["en"]
    return ["vi", "en"]


def parse_lrclib_lyrics(raw: str) -> list[dict[str, str]]:
    lines: list[dict[str, str]] = []
    for row in raw.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        trimmed = row.strip()
        if not trimmed or _LRC_META_RE.match(trimmed):
            continue
        stripped = _LRC_TAG_RE.sub("", trimmed).strip()
        if not stripped or stripped in {"♪", "♫", "..."}:
            continue
        lines.append({"id": f"l{len(lines) + 1:03d}", "text": stripped})
        if len(lines) >= MAX_LYRIC_LINES:
            break
    return lines


def _clean_title(title: str) -> str:
    cleaned = _NOISE_SUFFIX_RE.sub("", title).strip()
    return cleaned or title.strip()


def _primary_artist(artist: str) -> str:
    first = re.split(r"\s*(?:,|&|feat\.?|ft\.?|x)\s*", artist, maxsplit=1, flags=re.IGNORECASE)[0]
    return first.strip() or artist.strip()


def _extract_best_candidate(
    candidates: list[dict[str, Any]],
    duration_sec: int | None,
) -> tuple[dict[str, Any] | None, bool]:
    """Return (best_record_with_lyrics, saw_instrumental)."""
    saw_instrumental = False
    scored: list[tuple[float, dict[str, Any]]] = []

    for item in candidates:
        synced = (item.get("syncedLyrics") or "").strip()
        plain = (item.get("plainLyrics") or "").strip()
        if not synced and not plain:
            if item.get("instrumental"):
                saw_instrumental = True
            continue

        score = 10.0 if synced else 5.0
        cand_dur = item.get("duration")
        if duration_sec is not None and isinstance(cand_dur, (int, float)):
            diff = abs(float(cand_dur) - float(duration_sec))
            if diff <= 3:
                score += 6.0
            elif diff <= 8:
                score += 3.0
            elif diff > 25:
                score -= 4.0
        scored.append((score, item))

    if not scored:
        return None, saw_instrumental

    scored.sort(key=lambda pair: pair[0], reverse=True)
    return scored[0][1], saw_instrumental


def _record_to_fetched(record: dict[str, Any]) -> FetchedLyrics | None:
    synced = (record.get("syncedLyrics") or "").strip()
    plain = (record.get("plainLyrics") or "").strip()
    raw = synced or plain
    if not raw:
        return None
    lines = parse_lrclib_lyrics(raw)
    if not lines:
        return None
    source_lang = detect_source_language(lines)
    return FetchedLyrics(
        lyric_source="lrclib-synced" if synced else "lrclib-plain",
        lines=lines,
        source_language=source_lang,
        recommended_targets=get_recommended_targets(source_lang),
    )


def fetch_lyrics_from_lrclib(
    *,
    title: str,
    artist: str,
    album: str | None = None,
    duration_ms: int | None = None,
) -> FetchedLyrics:
    duration_sec = round(duration_ms / 1000) if duration_ms and duration_ms > 0 else None
    clean_title = _clean_title(title)
    primary_artist = _primary_artist(artist)
    saw_instrumental = False

    try:
        with httpx.Client(
            base_url=LRCLIB_BASE_URL,
            timeout=8.0,
            headers={"User-Agent": LRCLIB_USER_AGENT},
        ) as client:
            # 1. Exact lookup
            params: dict[str, str | int] = {
                "track_name": title.strip(),
                "artist_name": artist.strip(),
            }
            if album and album.strip():
                params["album_name"] = album.strip()
            if duration_sec is not None:
                params["duration"] = duration_sec

            exact = client.get("/api/get", params=params)
            if exact.status_code == 200:
                data = exact.json()
                if isinstance(data, dict):
                    parsed = _record_to_fetched(data)
                    if parsed is not None:
                        return parsed
                    if data.get("instrumental"):
                        saw_instrumental = True

            # 2. Structured search with original title & primary artist
            search_queries: list[dict[str, str]] = [
                {"track_name": title.strip(), "artist_name": primary_artist},
            ]
            if clean_title.lower() != title.strip().lower():
                search_queries.append(
                    {"track_name": clean_title, "artist_name": primary_artist}
                )
            search_queries.append({"q": f"{clean_title} {primary_artist}".strip()})

            for query_params in search_queries:
                resp = client.get("/api/search", params=query_params)
                if resp.status_code != 200:
                    continue
                items = resp.json()
                if not isinstance(items, list) or not items:
                    continue
                best, found_inst = _extract_best_candidate(items, duration_sec)
                saw_instrumental = saw_instrumental or found_inst
                if best is not None:
                    parsed = _record_to_fetched(best)
                    if parsed is not None:
                        return parsed
    except httpx.HTTPError as exc:
        raise LyricsFetchError(f"Không kết nối được LRCLIB: {exc}") from exc

    if saw_instrumental:
        raise LyricsInstrumentalError("Bài hát này là nhạc không lời (instrumental).")
    raise LyricsNotFoundError("Không tìm thấy lời bài hát trên LRCLIB.")
