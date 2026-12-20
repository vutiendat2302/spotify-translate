from collections.abc import Generator
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from spotify_translate_api.api.v1 import server as server_api
from spotify_translate_api.config import get_settings
from spotify_translate_api.main import app
from spotify_translate_db import Base, get_db


def _create_client() -> TestClient:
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
    return TestClient(app)


def test_server_status_and_export(tmp_path: Path, monkeypatch) -> None:
    bundle = tmp_path / "spotify-translate.js"
    bundle.write_text("console.log('spotify-translate');", encoding="utf-8")
    monkeypatch.setattr(server_api, "_extension_bundle_path", lambda: bundle)

    client = _create_client()
    try:
        res = client.get("/api/v1/server/status")
        assert res.status_code == 200
        body = res.json()
        assert body["service"] == "spotify-translate-api"
        assert body["database"]["status"] == "up"
        assert body["extension_bundle"]["available"] is True
        assert body["extension_bundle"]["size_bytes"] == len("console.log('spotify-translate');")

        # Extension download is public
        dl = client.get("/api/v1/server/extension.js")
        assert dl.status_code == 200
        assert "spotify-translate" in dl.text

        # Export returns valid structure
        exp = client.get("/api/v1/server/export")
        assert exp.status_code == 200
        assert exp.json()["track_count"] == 0
    finally:
        app.dependency_overrides.clear()


def test_strict_auth_enforced_in_production(monkeypatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("APP_ACCESS_TOKEN", "super_secret_token_123")
    get_settings.cache_clear()

    client = _create_client()
    try:
        unauth = client.get("/api/v1/server/status")
        assert unauth.status_code == 401

        wrong = client.get(
            "/api/v1/server/status",
            headers={"Authorization": "Bearer wrong_token"},
        )
        assert wrong.status_code == 401

        ok = client.get(
            "/api/v1/server/status",
            headers={"Authorization": "Bearer super_secret_token_123"},
        )
        assert ok.status_code == 200
        assert ok.json()["strict_auth"] is True
    finally:
        app.dependency_overrides.clear()
        get_settings.cache_clear()
