from collections.abc import Generator

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from spotify_translate_ai import TranslatedLine, TranslationRequest, TranslationResponse
from spotify_translate_api.api.v1 import playlists as playlists_api
from spotify_translate_api.api.v1 import translations as translations_api
from spotify_translate_api.integrations.lrclib import (
    FetchedLyrics,
    LyricsInstrumentalError,
    LyricsNotFoundError,
)
from spotify_translate_api.main import app
from spotify_translate_db import Base, get_db


class DummyProvider:
    model = "dummy-playlist-model"

    def __init__(self) -> None:
        self.calls = 0

    def translate(self, request: TranslationRequest) -> TranslationResponse:
        self.calls += 1
        return TranslationResponse(
            lines=[
                TranslatedLine(id=line.id, translation=f"[{request.target_language}] {line.text}")
                for line in request.lines
            ]
        )


def _create_client(monkeypatch) -> tuple[TestClient, DummyProvider]:
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    testing_session = sessionmaker(bind=engine, autoflush=False, autocommit=False)

    def override_get_db() -> Generator[Session, None, None]:
        db = testing_session()
        try:
            yield db
        finally:
            db.close()

    provider = DummyProvider()
    app.dependency_overrides[get_db] = override_get_db
    monkeypatch.setattr(translations_api, "create_ai_provider", lambda: provider)
    monkeypatch.setattr(playlists_api, "create_ai_provider", lambda: provider)
    return TestClient(app), provider


def test_playlists_sync_list_detail_and_delete(monkeypatch) -> None:
    client, _provider = _create_client(monkeypatch)
    try:
        # Translate one track so playlist translation coverage shows 1/2
        tr = client.post(
            "/api/v1/translations/batch",
            json={
                "track": {
                    "source": "spotify",
                    "external_id": "spotify:track:t1",
                    "title": "Song One",
                    "artist": "Artist A",
                },
                "source_language": "vi",
                "target_languages": ["en"],
                "lines": [{"id": "l001", "text": "Xin chào"}],
            },
        )
        assert tr.status_code == 200

        # Sync playlist
        sync_res = client.post(
            "/api/v1/playlists/sync",
            json={
                "playlists": [
                    {
                        "external_id": "spotify:playlist:p1",
                        "name": "Nhạc Chill",
                        "owner_name": "Dat",
                        "tracks": [
                            {
                                "external_id": "spotify:track:t1",
                                "title": "Song One",
                                "artist": "Artist A",
                            },
                            {
                                "external_id": "spotify:track:t2",
                                "title": "Song Two",
                                "artist": "Artist B",
                            },
                        ],
                    }
                ]
            },
        )
        assert sync_res.status_code == 200
        assert sync_res.json() == {"synced_playlists": 1, "synced_tracks": 2}

        # List playlists
        listed = client.get("/api/v1/playlists")
        assert listed.status_code == 200
        body = listed.json()
        assert body["total"] == 1
        pl = body["items"][0]
        assert pl["name"] == "Nhạc Chill"
        assert pl["track_count"] == 2
        assert pl["saved_track_count"] == 1
        assert pl["translated_track_count"] == 1

        # Detail
        detail = client.get(f"/api/v1/playlists/{pl['id']}")
        assert detail.status_code == 200
        tracks = detail.json()["tracks"]
        assert len(tracks) == 2
        assert tracks[0]["library_track_id"] is not None
        assert tracks[0]["available_languages"] == ["en"]
        assert tracks[1]["library_track_id"] is None

        # Delete
        deleted = client.delete(f"/api/v1/playlists/{pl['id']}")
        assert deleted.status_code == 204
        assert client.get("/api/v1/playlists").json()["total"] == 0
    finally:
        app.dependency_overrides.clear()


def test_playlist_translate_from_lrclib_and_cross_version_cache(monkeypatch) -> None:
    client, provider = _create_client(monkeypatch)

    def fake_lrclib(*, title: str, artist: str, album=None, duration_ms=None) -> FetchedLyrics:
        if title == "Missing Song":
            raise LyricsNotFoundError("Không tìm thấy lời bài hát trên LRCLIB.")
        if title == "Piano Solo":
            raise LyricsInstrumentalError("Bài hát này là nhạc không lời (instrumental).")
        return FetchedLyrics(
            lyric_source="lrclib-synced",
            lines=[
                {"id": "l001", "text": "Em, ngày em đánh rơi nụ cười!"},
                {"id": "l002", "text": "Vào anh."},
            ],
            source_language="vi",
            recommended_targets=["en", "zh"],
        )

    monkeypatch.setattr(playlists_api, "fetch_lyrics_from_lrclib", fake_lrclib)

    try:
        client.post(
            "/api/v1/playlists/sync",
            json={
                "playlists": [
                    {
                        "external_id": "spotify:playlist:p2",
                        "name": "V-Pop",
                        "tracks": [
                            {
                                "external_id": "spotify:track:nangtho",
                                "title": "Nàng Thơ",
                                "artist": "Hoàng Dũng",
                            },
                            {
                                "external_id": "spotify:track:missing",
                                "title": "Missing Song",
                                "artist": "Unknown",
                            },
                            {
                                "external_id": "spotify:track:piano",
                                "title": "Piano Solo",
                                "artist": "Mozart",
                            },
                        ],
                    }
                ]
            },
        )
        pl_id = client.get("/api/v1/playlists").json()["items"][0]["id"]

        # 1. Translate track 0 from LRCLIB
        res = client.post(f"/api/v1/playlists/{pl_id}/tracks/0/translate")
        assert res.status_code == 200
        body = res.json()
        assert body["status"] == "translated"
        assert body["source_language"] == "vi"
        assert set(body["available_languages"]) == {"en", "zh"}
        assert provider.calls == 2

        # 2. Second translate call returns already_translated with 0 AI calls
        again = client.post(f"/api/v1/playlists/{pl_id}/tracks/0/translate")
        assert again.status_code == 200
        assert again.json()["status"] == "already_translated"
        assert provider.calls == 2

        # 3. Spotify Desktop plays same track with slightly different punctuation -> cache hit!
        desktop_hit = client.post(
            "/api/v1/translations/batch",
            json={
                "track": {
                    "source": "spotify",
                    "external_id": "spotify:track:nangtho",
                    "title": "Nàng Thơ",
                    "artist": "Hoàng Dũng",
                },
                "lyric_source": "spotify-native-dom",
                "source_language": "vi",
                "target_languages": ["en", "zh"],
                "lines": [
                    {"id": "l001", "text": "Em ngày em đánh rơi nụ cười"},
                    {"id": "l002", "text": "Vào anh"},
                ],
                "cache_only": True,
            },
        )
        assert desktop_hit.status_code == 200
        assert set(desktop_hit.json()["translations"].keys()) == {"en", "zh"}
        assert desktop_hit.json()["translations"]["en"]["cached"] is True
        assert provider.calls == 2

        # 4. Missing lyrics & instrumental handled gracefully
        nf = client.post(f"/api/v1/playlists/{pl_id}/tracks/1/translate")
        assert nf.status_code == 200
        assert nf.json()["status"] == "not_found"

        inst = client.post(f"/api/v1/playlists/{pl_id}/tracks/2/translate")
        assert inst.status_code == 200
        assert inst.json()["status"] == "instrumental"
    finally:
        app.dependency_overrides.clear()
