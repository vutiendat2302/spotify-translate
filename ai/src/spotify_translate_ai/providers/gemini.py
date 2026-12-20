import logging
import threading
import time
from collections import deque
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

# TPM budget is 250K while RPM is tight (15 RPM), so larger chunks minimize RPM burn.
MAX_LINES_PER_CHUNK = 140


class TranslationUsage(BaseModel):
    input_tokens: int | None = None
    output_tokens: int | None = None


class TranslationExecutionResult(BaseModel):
    response: TranslationResponse
    usage: TranslationUsage
    model_used: str = ""


class TranslationProvider(Protocol):
    model: str

    def translate(self, request: TranslationRequest) -> TranslationResponse: ...


class AIRateLimitError(RuntimeError):
    """Raised when the AI provider returns HTTP 429 after retries / fallbacks."""


class AITranslationError(RuntimeError):
    """Raised when the AI provider fails or returns invalid structured output."""


def _is_retryable_server_error(exc: Exception) -> bool:
    if isinstance(exc, genai_errors.APIError):
        return exc.code in {500, 502, 503, 504}
    return False


class _ModelRateLimiter:
    """Process-wide per-model sliding-window RPM pacer and 429 cooldown tracker."""

    def __init__(self) -> None:
        self._guard = threading.Lock()
        self._timestamps: dict[str, deque[float]] = {}
        self._cooldown_until: dict[str, float] = {}
        self._model_locks: dict[str, threading.Lock] = {}

    def _get_model_lock(self, model: str) -> threading.Lock:
        with self._guard:
            lock = self._model_locks.get(model)
            if lock is None:
                lock = threading.Lock()
                self._model_locks[model] = lock
            return lock

    def is_in_cooldown(self, model: str) -> bool:
        with self._guard:
            until = self._cooldown_until.get(model, 0.0)
            return time.monotonic() < until

    def remaining_cooldown(self, model: str) -> float:
        with self._guard:
            until = self._cooldown_until.get(model, 0.0)
            return max(0.0, until - time.monotonic())

    def mark_rate_limited(self, model: str, cooldown_seconds: float = 65.0) -> None:
        with self._guard:
            self._cooldown_until[model] = max(
                self._cooldown_until.get(model, 0.0),
                time.monotonic() + cooldown_seconds,
            )

    def acquire(
        self,
        model: str,
        *,
        max_rpm: int,
        min_interval_seconds: float,
    ) -> None:
        """Reserve one request slot for `model`, sleeping smoothly to stay under RPM limits."""
        if max_rpm <= 0 and min_interval_seconds <= 0:
            return

        lock = self._get_model_lock(model)
        with lock:
            while True:
                now = time.monotonic()
                sleep_for = 0.0
                with self._guard:
                    bucket = self._timestamps.setdefault(model, deque())
                    # Purge entries older than 61s
                    while bucket and (now - bucket[0]) >= 61.0:
                        bucket.popleft()

                    if max_rpm > 0 and len(bucket) >= max_rpm:
                        sleep_for = max(sleep_for, 61.0 - (now - bucket[0]))

                    if min_interval_seconds > 0 and bucket:
                        elapsed = now - bucket[-1]
                        if elapsed < min_interval_seconds:
                            sleep_for = max(sleep_for, min_interval_seconds - elapsed)

                    if sleep_for <= 0.0:
                        bucket.append(now)
                        return

                logger.info(
                    "Rate limiter pacing model=%s for %.2fs to stay under %d RPM",
                    model,
                    sleep_for,
                    max_rpm,
                )
                time.sleep(min(sleep_for, 5.0))


_GLOBAL_LIMITER = _ModelRateLimiter()


class GeminiProvider:
    """Official google-genai SDK adapter with structured output, RPM pacing, and model fallback."""

    def __init__(
        self,
        api_key: str,
        model: str,
        *,
        fallback_models: list[str] | None = None,
        max_rpm: int = 10,
        min_interval_seconds: float = 4.5,
        cooldown_seconds: float = 65.0,
        max_retries: int = 1,
        timeout_seconds: float = 45.0,
    ) -> None:
        self.api_key = api_key
        self.model = model
        self.fallback_models = [
            m.strip() for m in (fallback_models or []) if m.strip() and m.strip() != model
        ]
        self.max_rpm = max_rpm
        self.min_interval_seconds = min_interval_seconds
        self.cooldown_seconds = cooldown_seconds
        self.max_retries = max_retries
        self.timeout_seconds = timeout_seconds
        self.last_used_model = model

    @property
    def candidate_models(self) -> list[str]:
        return [self.model, *self.fallback_models]

    def _invoke_single_model(
        self,
        client: genai.Client,
        model_name: str,
        prompt: str,
        request: TranslationRequest,
    ) -> TranslationExecutionResult:
        last_exc: Exception | None = None
        for attempt in range(self.max_retries + 1):
            _GLOBAL_LIMITER.acquire(
                model_name,
                max_rpm=self.max_rpm,
                min_interval_seconds=self.min_interval_seconds,
            )
            try:
                result = client.models.generate_content(
                    model=model_name,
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
                self.last_used_model = model_name
                logger.info(
                    "Gemini translated %d lines -> %s (model=%s, in_tokens=%s, out_tokens=%s)",
                    len(request.lines),
                    request.target_language,
                    model_name,
                    usage.input_tokens,
                    usage.output_tokens,
                )
                return TranslationExecutionResult(
                    response=aligned,
                    usage=usage,
                    model_used=model_name,
                )
            except ValueError as exc:
                last_exc = exc
                if attempt < self.max_retries:
                    time.sleep(0.5 * (attempt + 1))
                    continue
                raise AITranslationError(f"Invalid AI response schema: {exc}") from exc
            except genai_errors.APIError as exc:
                last_exc = exc
                if exc.code == 429:
                    _GLOBAL_LIMITER.mark_rate_limited(model_name, self.cooldown_seconds)
                    logger.warning(
                        "Model %s hit HTTP 429 — entering %.0fs cooldown",
                        model_name,
                        self.cooldown_seconds,
                    )
                    raise AIRateLimitError(
                        f"Model {model_name} đạt giới hạn tốc độ (HTTP 429)."
                    ) from exc
                if _is_retryable_server_error(exc) and attempt < self.max_retries:
                    time.sleep(2.0 * (attempt + 1))
                    continue
                raise AITranslationError(
                    f"Gemini API error ({exc.code}): {exc.message}"
                ) from exc
            except Exception as exc:
                last_exc = exc
                raise AITranslationError(f"Unexpected Gemini error: {exc}") from exc

        raise AITranslationError(f"Gemini translation failed: {last_exc}")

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

        models = self.candidate_models
        rate_limit_errors: list[str] = []

        # First pass: try any model not currently in 429 cooldown
        for model_name in models:
            if _GLOBAL_LIMITER.is_in_cooldown(model_name):
                rem = int(_GLOBAL_LIMITER.remaining_cooldown(model_name))
                rate_limit_errors.append(f"{model_name} (chờ {rem}s)")
                continue
            try:
                return self._invoke_single_model(client, model_name, prompt, request)
            except AIRateLimitError as exc:
                rate_limit_errors.append(str(exc))
                continue

        # All models are currently in cooldown — surface clear retry guidance
        min_wait = min(
            (int(_GLOBAL_LIMITER.remaining_cooldown(m)) for m in models),
            default=30,
        )
        raise AIRateLimitError(
            f"Tất cả model ({', '.join(models)}) đang tạm nghỉ chống rate limit "
            f"— thử lại sau ~{max(5, min_wait)} giây."
        )

    def translate_with_usage(self, request: TranslationRequest) -> TranslationExecutionResult:
        if len(request.lines) <= MAX_LINES_PER_CHUNK:
            return self._call_chunk(request)

        merged_lines: list[TranslatedLine] = []
        total_in = 0
        total_out = 0
        has_usage = False
        last_model = self.model

        for start in range(0, len(request.lines), MAX_LINES_PER_CHUNK):
            chunk_lines = request.lines[start : start + MAX_LINES_PER_CHUNK]
            chunk_req = TranslationRequest(
                target_language=request.target_language,
                source_language=request.source_language,
                lines=chunk_lines,
            )
            chunk_res = self._call_chunk(chunk_req)
            merged_lines.extend(chunk_res.response.lines)
            if chunk_res.model_used:
                last_model = chunk_res.model_used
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
            model_used=last_model,
        )

    def translate(self, request: TranslationRequest) -> TranslationResponse:
        return self.translate_with_usage(request).response
