from functools import lru_cache

from google.genai import errors as genai_errors
from langchain_core.exceptions import (
    ModelConnectionError,
    ModelError,
    ModelRateLimitError,
    ModelTimeoutError,
    OutputParserException,
)
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_google_genai.chat_models import ChatGoogleGenerativeAIError

from app.core.config import settings

try:
    import httpx as _httpx
except ImportError:  # pragma: no cover - optional runtime import guard
    _httpx = None

_TIMEOUT_EXCEPTIONS: tuple[type[BaseException], ...] = (
    (ModelTimeoutError, TimeoutError, _httpx.TimeoutException)
    if _httpx is not None
    else (ModelTimeoutError, TimeoutError)
)

_CONNECTION_EXCEPTIONS: tuple[type[BaseException], ...] = (
    (ModelConnectionError, ConnectionError, _httpx.ConnectError, _httpx.NetworkError)
    if _httpx is not None
    else (ModelConnectionError, ConnectionError)
)


class AIProviderError(Exception):
    """Classified upstream AI provider failure safe to expose via HTTP status."""

    status_code: int = 502
    code: str = "ai_provider_error"
    public_message: str = "Unable to generate AI insights right now. Please try again later."

    def __init__(self, *, provider_status_code: int | None = None) -> None:
        self.provider_status_code = provider_status_code
        super().__init__(self.public_message)


class AIProviderRateLimitError(AIProviderError):
    """Upstream AI provider rejected the request due to rate limiting."""

    status_code = 429
    code = "ai_rate_limited"
    public_message = "The AI service is temporarily rate-limited. Please try again shortly."


class AIProviderTimeoutError(AIProviderError):
    """Upstream AI provider request exceeded the configured timeout."""

    status_code = 504
    code = "ai_timeout"
    public_message = "The AI service timed out. Please try again shortly."


class AIProviderUnavailableError(AIProviderError):
    """Upstream AI provider is temporarily unavailable or unreachable."""

    status_code = 503
    code = "ai_unavailable"
    public_message = "The AI service is temporarily unavailable. Please try again later."


class AIProviderUpstreamError(AIProviderError):
    """Other classified upstream AI provider or structured-output failure."""

    status_code = 502
    code = "ai_provider_error"
    public_message = "Unable to generate AI insights right now. Please try again later."


def classify_ai_provider_error(exc: BaseException) -> AIProviderError | None:
    """Map known Gemini/LangChain/network exceptions to safe AIProviderError types.

    Returns ``None`` for unrelated application bugs so callers re-raise them
    instead of masking defects as upstream provider failures.
    """

    if isinstance(exc, AIProviderError):
        return exc

    if isinstance(exc, ModelRateLimitError):
        return AIProviderRateLimitError(provider_status_code=429)

    if isinstance(exc, _TIMEOUT_EXCEPTIONS):
        return AIProviderTimeoutError()

    if isinstance(exc, _CONNECTION_EXCEPTIONS):
        return AIProviderUnavailableError()

    if isinstance(exc, genai_errors.APIError):
        code = getattr(exc, "code", None)
        status_code = code if isinstance(code, int) else None
        if status_code == 429:
            return AIProviderRateLimitError(provider_status_code=status_code)
        if status_code in {408, 504}:
            return AIProviderTimeoutError(provider_status_code=status_code)
        if status_code == 503:
            return AIProviderUnavailableError(provider_status_code=status_code)
        return AIProviderUpstreamError(provider_status_code=status_code)

    if isinstance(exc, (ChatGoogleGenerativeAIError, ModelError, OutputParserException)):
        return AIProviderUpstreamError()

    return None


@lru_cache
def get_gemini_model() -> ChatGoogleGenerativeAI:
    """Return a cached Gemini chat model instance with bounded timeout and retries."""

    return ChatGoogleGenerativeAI(
        model=settings.GEMINI_MODEL,
        google_api_key=settings.GEMINI_API_KEY.get_secret_value(),
        timeout=settings.GEMINI_TIMEOUT_SECONDS,
        max_retries=settings.GEMINI_MAX_RETRIES,
        max_output_tokens=settings.GEMINI_MAX_OUTPUT_TOKENS,
    )
