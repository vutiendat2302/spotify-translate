from collections.abc import Generator

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from spotify_translate_ai import TranslatedLine, TranslationRequest, TranslationResponse
from spotify_translate_api.api.v1 import translations as translations_api
from spotify_translate_api.main import app
from spotify_translate_db import Base, get_db


class DummyProvider:
    model = "dummy-test-model"

    def translate(self, request: TranslationRequest) -> TranslationResponse:
        return TranslationResponse(
            lines=[
                TranslatedLine(id=line.id, translation=f"[{request.target_language}] {line.text}")
                for line in request.lines
            ]
        )


def _create_client(monkeypatch) -> TestClient:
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

    app.dependency_overrides[get_db] = override_get_db
    monkeypatch.setattr(translations_api, "create_ai_provider", lambda: DummyProvider())
    return TestClient(app)


def test_tracks_library_crud_and_filters(monkeypatch) -> None:
    client = _create_client(monkeypatch)
    try:
        # 1. Create an untranslated manual track
        created = client.post(
            "/api/v1/tracks",
            json={
                "title": "Nàng Thơ",
                "artist": "Hoàng Dũng",
                "lines": [
                    {"id": "l001", "text": "Em, ngày em đánh rơi nụ cười"},
                    {"id": "l002", "text": "Vào anh"},
                ],
            },
        )
        assert created.status_code == 201
        track1 = created.json()
        assert track1["title"] == "Nàng Thơ"
        assert len(track1["lines"]) == 2
        assert track1["translations"] == []

        # 2. Translate another track via batch API
        tr_res = client.post(
            "/api/v1/translations/batch",
            json={
                "track": {
                    "source": "spotify",
                    "external_id": "spotify:track:abc",
                    "title": "CILU",
                    "artist": "Da LAB",
                },
                "source_language": "vi",
                "target_languages": ["en", "zh"],
                "lines": [{"id": "l001", "text": "Chỉ cần có em"}],
            },
        )
        assert tr_res.status_code == 200

        # 3. List all tracks + check stats
        listing = client.get("/api/v1/tracks")
        assert listing.status_code == 200
        body = listing.json()
        assert body["total"] == 2
        assert body["stats"]["total_tracks"] == 2
        assert body["stats"]["translated_tracks"] == 1
        assert body["stats"]["untranslated_tracks"] == 1
        assert body["stats"]["total_translations"] == 2

        # 4. Filter translated only & search
        translated_only = client.get("/api/v1/tracks?status=translated&q=CILU")
        assert translated_only.status_code == 200
        assert translated_only.json()["total"] == 1
        cilu_id = translated_only.json()["items"][0]["id"]

        # 5. Fetch detail
        detail = client.get(f"/api/v1/tracks/{cilu_id}")
        assert detail.status_code == 200
        assert len(detail.json()["translations"]) == 2

        # 6. Delete manual track
        deleted = client.delete(f"/api/v1/tracks/{track1['id']}")
        assert deleted.status_code == 204
        assert client.get(f"/api/v1/tracks/{track1['id']}").status_code == 404
    finally:
        app.dependency_overrides.clear()
