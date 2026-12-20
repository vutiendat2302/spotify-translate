import pytest

from spotify_translate_api.config import get_settings


@pytest.fixture(autouse=True)
def _isolate_test_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    """Ensure unit tests run independently of the host's production .env file."""
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("APP_ACCESS_TOKEN", "")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()
