from fastapi.testclient import TestClient

from spotify_translate_api.api.v1 import health as health_module
from spotify_translate_api.main import app


def test_health_returns_ok_when_db_up(monkeypatch) -> None:
    monkeypatch.setattr(health_module, "check_database_connection", lambda: True)
    client = TestClient(app)

    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["service"] == "spotify-translate-api"
    assert body["database"] == "up"


def test_health_reports_db_down_without_crashing(monkeypatch) -> None:
    monkeypatch.setattr(health_module, "check_database_connection", lambda: False)
    client = TestClient(app)

    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["database"] == "down"
