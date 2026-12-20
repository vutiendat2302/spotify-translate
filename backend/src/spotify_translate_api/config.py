from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(REPO_ROOT / ".env", BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = "development"
    log_level: str = "INFO"
    public_base_url: str = "https://spotify.vtdat.com"

    api_host: str = "127.0.0.1"
    api_port: int = 4000
    web_port: int = 3200
    cors_origins: str = "http://localhost:3000,https://xpui.app.spotify.com"

    database_url: str = (
        "mysql+pymysql://spotify_user:123456@127.0.0.2:3306/spotify_translate?charset=utf8mb4"
    )
    app_access_token: str = ""

    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    gemini_fallback_models: str = "gemini-3.1-flash-lite,gemini-2.5-flash-lite"
    gemini_max_rpm: int = 10
    gemini_min_interval_seconds: float = 4.5

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def gemini_fallback_model_list(self) -> list[str]:
        return [
            m.strip()
            for m in self.gemini_fallback_models.split(",")
            if m.strip() and m.strip() != self.gemini_model.strip()
        ]

    @property
    def strict_auth_enabled(self) -> bool:
        expected = self.app_access_token.strip()
        return not (
            self.app_env == "development"
            and expected in {"", "change_me_personal_access_token"}
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()
