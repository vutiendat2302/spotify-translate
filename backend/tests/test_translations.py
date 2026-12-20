from collections.abc import Generator

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from spotify_translate_ai import TranslatedLine, TranslationRequest, TranslationResponse
from spotify_translate_api.api.v1 import translations as translations_api
from spotify_translate_api.main import app
from spotify_translate_db import Base, get_db


class FakeProvider:
    model = "fake-gemini-test"

    def __init__(self) -> None:
        self.calls = 0

    def translate(self, request: TranslationRequest) -> TranslationResponse:
        self.calls += 1
        return TranslationResponse(
            lines=[
                TranslatedLine(
                    id=line.id,
                    translation=f"[{request.target_language}] {line.text}",
                )
                for line in request.lines
            ]
        )


def _setup_test_client(monkeypatch) -> tuple[TestClient, FakeProvider]:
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

    fake_provider = FakeProvider()
    app.dependency_overrides[get_db] = override_get_db
    monkeypatch.setattr(translations_api, "create_ai_provider", lambda: fake_provider)
    return TestClient(app), fake_provider


def test_create_caches_in_db_and_preserves_manual_edits(monkeypatch) -> None:
    client, provider = _setup_test_client(monkeypatch)
    try:
        body = {
            "track": {
                "source": "spotify",
                "external_id": "spotify:track:demo1",
                "title": "Có Ai Thương Em Như Anh",
                "artist": "Tóc Tiên",
                "duration_ms": 231000,
            },
            "source_language": "vi",
            "target_language": "en",
            "lines": [
                {"id": "l001", "text": "Đường về chiều mưa rơi"},
                {"id": "l002", "text": "Thấy anh cùng ai bước chung"},
            ],
        }

        first = client.post("/api/v1/translations", json=body)
        assert first.status_code == 200
        first_data = first.json()
        assert first_data["cached"] is False
        assert provider.calls == 1
        assert first_data["lines"][0]["translation"] == "[en] Đường về chiều mưa rơi"

        # Second call hits DB cache — provider must NOT be called again
        second = client.post("/api/v1/translations", json=body)
        assert second.status_code == 200
        assert second.json()["cached"] is True
        assert provider.calls == 1

        # Manual edit line l001
        tid = first_data["id"]
        patch = client.patch(
            f"/api/v1/translations/{tid}",
            json={"lines": [{"id": "l001", "translation": "Walking home in the rain"}]},
        )
        assert patch.status_code == 200
        assert patch.json()["lines"][0]["is_manual_edit"] is True

        # Force retranslate preserves manual edit on l001
        retranslate = client.post(
            "/api/v1/translations", json={**body, "force_retranslate": True}
        )
        assert retranslate.status_code == 200
        assert provider.calls == 2
        re_lines = {item["id"]: item for item in retranslate.json()["lines"]}
        assert re_lines["l001"]["translation"] == "Walking home in the rain"
        assert re_lines["l001"]["is_manual_edit"] is True
    finally:
        app.dependency_overrides.clear()


def test_batch_endpoint_translates_multiple_targets(monkeypatch) -> None:
    client, provider = _setup_test_client(monkeypatch)
    try:
        res = client.post(
            "/api/v1/translations/batch",
            json={
                "track": {
                    "source": "spotify",
                    "external_id": "spotify:track:demo2",
                    "title": "Demo",
                    "artist": "Artist",
                },
                "source_language": "vi",
                "target_languages": ["en", "zh"],
                "lines": [{"id": "l001", "text": "Xin chào"}],
            },
        )
        assert res.status_code == 200
        data = res.json()
        assert set(data["translations"].keys()) == {"en", "zh"}
        assert provider.calls == 2
    finally:
        app.dependency_overrides.clear()


def test_batch_cache_only_never_calls_ai_but_returns_saved_translations(monkeypatch) -> None:
    client, provider = _setup_test_client(monkeypatch)
    try:
        payload = {
            "track": {
                "source": "spotify",
                "external_id": "spotify:track:cache-only-test",
                "title": "Cache Only Song",
                "artist": "Artist",
            },
            "source_language": "vi",
            "target_languages": ["en", "zh"],
            "lines": [{"id": "l001", "text": "Xin chào"}],
        }

        # Before translation exists: cache_only must NOT call AI and returns empty translations
        miss = client.post("/api/v1/translations/batch", json={**payload, "cache_only": True})
        assert miss.status_code == 200
        assert miss.json()["translations"] == {}
        assert provider.calls == 0

        # Translate normally once
        created = client.post("/api/v1/translations/batch", json=payload)
        assert created.status_code == 200
        assert provider.calls == 2

        # Now cache_only returns saved translations from DB without calling AI
        hit = client.post("/api/v1/translations/batch", json={**payload, "cache_only": True})
        assert hit.status_code == 200
        hit_data = hit.json()
        assert set(hit_data["translations"].keys()) == {"en", "zh"}
        assert hit_data["translations"]["en"]["cached"] is True
        assert provider.calls == 2
    finally:
        app.dependency_overrides.clear()
