import pytest

from spotify_translate_ai.schemas import (
    LyricInputLine,
    TranslatedLine,
    TranslationRequest,
    TranslationResponse,
    validate_line_alignment,
)


def test_validate_line_alignment_reorders_to_source_order() -> None:
    req = TranslationRequest(
        target_language="vi",
        lines=[
            LyricInputLine(id="l001", text="你好"),
            LyricInputLine(id="l002", text="再见"),
        ],
    )
    res = TranslationResponse(
        lines=[
            TranslatedLine(id="l002", translation="Tạm biệt"),
            TranslatedLine(id="l001", translation="Xin chào"),
        ]
    )

    aligned = validate_line_alignment(req, res)
    assert [line.id for line in aligned.lines] == ["l001", "l002"]


def test_validate_line_alignment_rejects_missing_id() -> None:
    req = TranslationRequest(
        target_language="vi",
        lines=[
            LyricInputLine(id="l001", text="你好"),
            LyricInputLine(id="l002", text="再见"),
        ],
    )
    res = TranslationResponse(lines=[TranslatedLine(id="l001", translation="Xin chào")])

    with pytest.raises(ValueError, match="mismatch"):
        validate_line_alignment(req, res)


def test_translation_request_supports_zh_target_for_pinyin_pipeline() -> None:
    req = TranslationRequest(
        target_language="zh",
        source_language="vi",
        lines=[LyricInputLine(id="l001", text="Xin chào")],
    )
    assert req.target_language == "zh"
    assert req.source_language == "vi"
