from typing import Literal

from pydantic import BaseModel, Field

TargetLanguage = Literal["vi", "en", "zh"]


class LyricInputLine(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    text: str


class TranslationRequest(BaseModel):
    target_language: TargetLanguage
    source_language: str | None = None
    lines: list[LyricInputLine] = Field(min_length=1)


class TranslatedLine(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    translation: str


class TranslationResponse(BaseModel):
    lines: list[TranslatedLine]


def validate_line_alignment(
    request: TranslationRequest, response: TranslationResponse
) -> TranslationResponse:
    """Ensure AI output has exact 1:1 matching IDs with no missing, duplicate, or extra IDs."""
    expected_ids = [line.id for line in request.lines]
    returned_ids = [line.id for line in response.lines]
    returned_set = set(returned_ids)

    if len(returned_set) != len(returned_ids):
        raise ValueError("AI translation returned duplicate line IDs.")

    expected_set = set(expected_ids)

    missing = expected_set - returned_set
    extra = returned_set - expected_set
    if missing or extra:
        raise ValueError(
            f"AI translation line IDs mismatch (missing={sorted(missing)}, extra={sorted(extra)})."
        )

    by_id = {line.id: line for line in response.lines}
    return TranslationResponse(lines=[by_id[line_id] for line_id in expected_ids])
