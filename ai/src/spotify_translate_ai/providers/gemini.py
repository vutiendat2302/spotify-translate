import logging
import time
from typing import Protocol

from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from pydantic import BaseModel

from spotify_translate_ai.prompts import SYSTEM_INSTRUCTION_V1, build_user_prompt_v1
from spotify_translate_ai.schemas import (
    TranslatedLine,
    TranslationRequest,
    TranslationResponse,
    validate_line_alignment,
)

logger = logging.getLogger(__name__)

MAX_LINES_PER_CHUNK = 80


class TranslationUsage(BaseModel):
    input_tokens: int | None = None
    output_tokens: int | None = None


class TranslationExecutionResult(BaseModel):
    response: TranslationResponse
    usage: TranslationUsage


class TranslationProvider(Protocol):
    model: str

    def translate(self, request: TranslationRequest) -> TranslationResponse: ...


class AIRateLimitError(RuntimeError):
    """Raised when the AI provider returns HTTP 429 after retries."""


class AITranslationError(RuntimeError):
    """Raised when the AI provider fails or returns invalid structured output."""


def _is_retryable_error(exc: Exception) -> bool:
    if isinstance(exc, genai_errors.APIError):
        return exc.code in {429, 500, 502, 503, 504}
    return False


class GeminiProvider:
    """Official google-genai SDK adapter with structured output and bounded retries."""

    def __init__(
        self,
        api_key: str,
        model: str,
        *,
        max_retries: int = 2,
        timeout_seconds: float = 45.0,
    ) -> None:
        self.api_key = api_key
        self.model = model
        self.max_retries = max_retries
        self.timeout_seconds = timeout_seconds

    def _call_chunk(self, request: TranslationRequest) -> TranslationExecutionResult:
        if not self.api_key:
            raise AITranslationError("GEMINI_API_KEY is not configured on backend.")
        if not self.model:
            raise AITranslationError("GEMINI_MODEL is not configured on backend.")

        client = genai.Client(
            api_key=self.api_key,
            http_options=types.HttpOptions(timeout=int(self.timeout_seconds * 1000)),
        )
        prompt = build_user_prompt_v1(request)

        last_exc: Exception | None = None
        for attempt in range(self.max_retries + 1):
            try:
                result = client.models.generate_content(
                    model=self.model,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        system_instruction=SYSTEM_INSTRUCTION_V1,
                        response_mime_type="application/json",
                        response_schema=TranslationResponse,
                        temperature=0.2,
                    ),
                )
                raw_text = result.text or ""
                parsed = TranslationResponse.model_validate_json(raw_text)
                aligned = validate_line_alignment(request, parsed)

                usage_meta = getattr(result, "usage_metadata", None)
                usage = TranslationUsage(
                    input_tokens=getattr(usage_meta, "prompt_token_count", None),
                    output_tokens=getattr(usage_meta, "candidates_token_count", None),
                )
                logger.info(
                    "Gemini translated %d lines -> %s (model=%s, in_tokens=%s, out_tokens=%s)",
                    len(request.lines),
                    request.target_language,
                    self.model,
                    usage.input_tokens,
                    usage.output_tokens,
                )
                return TranslationExecutionResult(response=aligned, usage=usage)
            except ValueError as exc:
                last_exc = exc
                if attempt < self.max_retries:
                    time.sleep(0.5 * (attempt + 1))
                    continue
                raise AITranslationError(f"Invalid AI response schema: {exc}") from exc
            except genai_errors.APIError as exc:
                last_exc = exc
                if _is_retryable_error(exc) and attempt < self.max_retries:
                    time.sleep(1.5 * (2**attempt))
                    continue
                if exc.code == 429:
                    raise AIRateLimitError("Gemini rate limit exceeded (HTTP 429).") from exc
                raise AITranslationError(f"Gemini API error ({exc.code}): {exc.message}") from exc
            except Exception as exc:
                last_exc = exc
                raise AITranslationError(f"Unexpected Gemini error: {exc}") from exc

        raise AITranslationError(f"Gemini translation failed: {last_exc}")

    def translate_with_usage(self, request: TranslationRequest) -> TranslationExecutionResult:
        if len(request.lines) <= MAX_LINES_PER_CHUNK:
            return self._call_chunk(request)

        merged_lines: list[TranslatedLine] = []
        total_in = 0
        total_out = 0
        has_usage = False

        for start in range(0, len(request.lines), MAX_LINES_PER_CHUNK):
            chunk_lines = request.lines[start : start + MAX_LINES_PER_CHUNK]
            chunk_req = TranslationRequest(
                target_language=request.target_language,
                source_language=request.source_language,
                lines=chunk_lines,
            )
            chunk_res = self._call_chunk(chunk_req)
            merged_lines.extend(chunk_res.response.lines)
            if chunk_res.usage.input_tokens is not None:
                total_in += chunk_res.usage.input_tokens
                has_usage = True
            if chunk_res.usage.output_tokens is not None:
                total_out += chunk_res.usage.output_tokens
                has_usage = True

        full_response = validate_line_alignment(
            request, TranslationResponse(lines=merged_lines)
        )
        return TranslationExecutionResult(
            response=full_response,
            usage=TranslationUsage(
                input_tokens=total_in if has_usage else None,
                output_tokens=total_out if has_usage else None,
            ),
        )

    def translate(self, request: TranslationRequest) -> TranslationResponse:
        return self.translate_with_usage(request).response
