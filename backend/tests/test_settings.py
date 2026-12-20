from collections.abc import Generator

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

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


def test_user_settings_get_and_update() -> None:
    client = _create_client()
    try:
        res = client.get("/api/v1/settings")
        assert res.status_code == 200
        assert res.json()["target_language"] == "vi"
        assert res.json()["show_pinyin"] is True

        upd = client.put(
            "/api/v1/settings",
            json={
                "target_language": "en",
                "show_pinyin": False,
                "show_translation": True,
            },
        )
        assert upd.status_code == 200
        assert upd.json()["target_language"] == "en"
        assert upd.json()["show_pinyin"] is False
    finally:
        app.dependency_overrides.clear()
