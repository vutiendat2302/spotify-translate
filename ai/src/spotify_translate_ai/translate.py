from spotify_translate_ai.providers.gemini import TranslationProvider
from spotify_translate_ai.schemas import (
    TranslationRequest,
    TranslationResponse,
    validate_line_alignment,
)


def translate_lyrics(
    request: TranslationRequest, provider: TranslationProvider
) -> TranslationResponse:
    """Orchestrate translation through a provider and strictly validate line alignment."""
    raw_response = provider.translate(request)
    return validate_line_alignment(request, raw_response)
