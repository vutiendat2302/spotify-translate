from spotify_translate_ai.providers import GeminiProvider
from spotify_translate_api.config import get_settings


def create_ai_provider() -> GeminiProvider:
    settings = get_settings()
    return GeminiProvider(
        api_key=settings.gemini_api_key,
        model=settings.gemini_model,
        fallback_models=settings.gemini_fallback_model_list,
        max_rpm=settings.gemini_max_rpm,
        min_interval_seconds=settings.gemini_min_interval_seconds,
    )
