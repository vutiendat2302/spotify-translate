from spotify_translate_ai.prompts import PROMPT_VERSION
from spotify_translate_ai.schemas import (
    LyricInputLine,
    TranslatedLine,
    TranslationRequest,
    TranslationResponse,
    validate_line_alignment,
)
from spotify_translate_ai.translate import translate_lyrics

__version__ = "0.1.0"

__all__ = [
    "PROMPT_VERSION",
    "LyricInputLine",
    "TranslatedLine",
    "TranslationRequest",
    "TranslationResponse",
    "__version__",
    "translate_lyrics",
    "validate_line_alignment",
]
