"""Versioned prompt templates for lyrics translation."""

import json

from spotify_translate_ai.schemas import TargetLanguage, TranslationRequest

PROMPT_VERSION = "v1"

LANGUAGE_NAMES: dict[TargetLanguage, str] = {
    "vi": "Vietnamese",
    "en": "English",
    "zh": "Simplified Chinese",
}

SYSTEM_INSTRUCTION_V1 = (
    "You are an expert song lyrics translator. Translate naturally using the full song context, "
    "keeping pronouns, emotion, and poetic flow consistent across the whole song. "
    "You MUST preserve every input line ID exactly once, in order, with no missing, merged, "
    "duplicated, or extra lines. Do not include timestamps or explanations."
)


def build_user_prompt_v1(request: TranslationRequest) -> str:
    target_name = LANGUAGE_NAMES[request.target_language]
    extra_rule = (
        "Output natural Simplified Chinese characters only (no Pinyin, no explanations)."
        if request.target_language == "zh"
        else f"Output natural {target_name} only."
    )
    payload = {
        "targetLanguage": request.target_language,
        "sourceLanguage": request.source_language,
        "lines": [{"id": line.id, "text": line.text} for line in request.lines],
    }
    return (
        f"Translate each lyric line below into {target_name}. {extra_rule}\n"
        f"Input JSON:\n{json.dumps(payload, ensure_ascii=False)}"
    )
