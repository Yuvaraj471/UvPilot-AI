import math
from collections import Counter
from functools import lru_cache
from pathlib import Path

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parents[2]

MIN_PRODUCTION_SECRET_LENGTH = 32
_MIN_PRODUCTION_SECRET_UNIQUE_CHARS = 10
_MIN_PRODUCTION_SECRET_ENTROPY = 3.0

_KNOWN_PLACEHOLDER_SECRETS: frozenset[str] = frozenset(
    {
        "",
        "secret",
        "changeme",
        "change_me",
        "default",
        "password",
        "example",
        "test",
        "testing",
        "placeholder",
        "development",
        "dev-secret",
        "dummy",
        "your_secret_key",
        "replace_with_a_secure_random_secret",
        "uvpilot-secret",
    }
)

_WEAK_SECRET_MARKERS: tuple[str, ...] = (
    "replace_with",
    "change_me",
    "changeme",
    "your_secret",
    "your-secret",
    "placeholder",
    "not-for-production",
    "not_for_production",
    "dev-only",
    "test-only",
    "example",
    "dummy",
)


def _shannon_entropy(value: str) -> float:
    counts = Counter(value)
    length = len(value)
    if length == 0:
        return 0.0
    return -sum((count / length) * math.log2(count / length) for count in counts.values())


def _is_repeated_pattern(value: str) -> bool:
    length = len(value)
    for period in (1, 2, 3, 4):
        if length >= period * 2 and value == (value[:period] * (length // period + 1))[:length]:
            return True
    if length % 2 == 0 and value == value[: length // 2] * 2:
        return True
    if length % 3 == 0 and value == value[: length // 3] * 3:
        return True
    return False


def _validate_production_secret(field_name: str, secret: SecretStr | None) -> None:
    """Fail fast on missing, placeholder, short, or low-entropy production secrets.

    Never includes the supplied secret value in exception messages.
    """

    raw = secret.get_secret_value() if secret is not None else ""
    value = raw.strip()

    if not value:
        raise ValueError(f"{field_name} must be set and non-blank when APP_ENV=production.")

    lowered = value.lower()
    if lowered in _KNOWN_PLACEHOLDER_SECRETS or any(
        marker in lowered for marker in _WEAK_SECRET_MARKERS
    ):
        raise ValueError(
            f"{field_name} must not use a placeholder, example, or default value "
            "when APP_ENV=production."
        )

    if len(value) < MIN_PRODUCTION_SECRET_LENGTH:
        raise ValueError(
            f"{field_name} must be at least {MIN_PRODUCTION_SECRET_LENGTH} characters "
            "when APP_ENV=production."
        )

    if (
        len(set(value)) < _MIN_PRODUCTION_SECRET_UNIQUE_CHARS
        or _is_repeated_pattern(value)
        or _shannon_entropy(value) < _MIN_PRODUCTION_SECRET_ENTROPY
    ):
        raise ValueError(
            f"{field_name} has insufficient entropy for APP_ENV=production; "
            "generate a cryptographically random secret "
            '(for example: python -c "import secrets; print(secrets.token_urlsafe(32))").'
        )


class Settings(BaseSettings):
    """Application configuration loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
        hide_input_in_errors=True,
    )

    # Application
    APP_NAME: str = "UvPilot-AI"
    APP_ENV: str = "development"
    DEBUG: bool = False
    API_V1_PREFIX: str = "/api/v1"

    # Backend
    BACKEND_HOST: str = "127.0.0.1"
    BACKEND_PORT: int = Field(default=8000, ge=1, le=65535)

    # Frontend
    FRONTEND_URL: str = "http://localhost:3000"

    # Database
    DATABASE_URL: str

    # Gemini AI
    GEMINI_API_KEY: SecretStr
    GEMINI_MODEL: str = "gemini-3.5-flash-lite"
    GEMINI_TIMEOUT_SECONDS: float = Field(default=30.0, gt=0, le=300.0)
    GEMINI_MAX_RETRIES: int = Field(default=2, ge=0, le=5)
    GEMINI_MAX_OUTPUT_TOKENS: int = Field(default=2048, ge=128, le=8192)

    # Google Authentication
    GOOGLE_CLIENT_ID: str | None = None

    # Email / SMTP
    SMTP_HOST: str = "smtp.gmail.com"
    SMTP_PORT: int = Field(default=587, ge=1, le=65535)
    SMTP_USERNAME: str | None = None
    SMTP_PASSWORD: SecretStr | None = None
    SMTP_FROM_EMAIL: str | None = None
    SMTP_FROM_NAME: str = "UvPilot-AI"
    SMTP_USE_TLS: bool = True

    # Automation Notifications (opt-in; defaults off for safety)
    AUTOMATION_NOTIFICATIONS_ENABLED: bool = False

    # Security
    SECRET_KEY: SecretStr
    ACCESS_TOKEN_EXPIRE_MINUTES: int = Field(default=30, ge=1)
    INVITATION_EXPIRE_HOURS: int = Field(default=72, ge=1)
    ALGORITHM: str = "HS256"

    # Logging
    LOG_LEVEL: str = "INFO"
    LOG_FORMAT: str = "text"

    # Redis & Rate Limiting (isolated instances: protected counters vs AI cache)
    RATE_LIMIT_ENABLED: bool = False
    RATE_LIMIT_REDIS_URL: SecretStr | None = None
    AI_CACHE_REDIS_URL: SecretStr | None = None
    REDIS_SOCKET_TIMEOUT_SECONDS: float = Field(default=2.0, gt=0, le=30.0)
    INTERNAL_PROXY_SECRET: SecretStr | None = None

    # AI Insights Quotas & Safe Caching
    AI_QUOTA_ENABLED: bool = False
    AI_CACHE_ENABLED: bool = False
    AI_ORG_PER_MINUTE_LIMIT: int = Field(default=10, ge=1, le=1000)
    AI_USER_PER_MINUTE_LIMIT: int = Field(default=5, ge=1, le=1000)
    AI_ORG_DAILY_LIMIT: int = Field(default=50, ge=1, le=100000)
    AI_INSIGHTS_CACHE_TTL_SECONDS: int = Field(default=900, ge=1, le=86400)

    @field_validator("APP_ENV")
    @classmethod
    def validate_app_env(cls, value: str) -> str:
        value = value.lower().strip()

        allowed = {"development", "testing", "production"}

        if value not in allowed:
            raise ValueError(f"APP_ENV must be one of: {', '.join(sorted(allowed))}")

        return value

    @field_validator("API_V1_PREFIX")
    @classmethod
    def validate_api_prefix(cls, value: str) -> str:
        value = value.strip()

        if not value.startswith("/"):
            raise ValueError("API_V1_PREFIX must start with '/'")

        if value != "/" and value.endswith("/"):
            raise ValueError("API_V1_PREFIX must not end with '/'")

        return value

    @field_validator("GEMINI_TIMEOUT_SECONDS")
    @classmethod
    def validate_gemini_timeout(cls, value: float) -> float:
        if not math.isfinite(value):
            raise ValueError("GEMINI_TIMEOUT_SECONDS must be a finite positive number.")
        return value

    @field_validator("REDIS_SOCKET_TIMEOUT_SECONDS")
    @classmethod
    def validate_redis_timeout(cls, value: float) -> float:
        if not math.isfinite(value):
            raise ValueError("REDIS_SOCKET_TIMEOUT_SECONDS must be a finite positive number.")
        return value

    @field_validator("LOG_LEVEL")
    @classmethod
    def validate_log_level(cls, value: str) -> str:
        value = value.upper().strip()

        allowed = {"DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"}

        if value not in allowed:
            raise ValueError(f"LOG_LEVEL must be one of: {', '.join(sorted(allowed))}")

        return value

    @field_validator("LOG_FORMAT")
    @classmethod
    def validate_log_format(cls, value: str) -> str:
        value = value.lower().strip()

        allowed = {"text", "json"}

        if value not in allowed:
            raise ValueError(f"LOG_FORMAT must be one of: {', '.join(sorted(allowed))}")

        return value

    @model_validator(mode="after")
    def validate_production_security(self) -> "Settings":
        """Enforce fail-fast secret requirements in production without affecting dev/test."""

        if self.APP_ENV == "production":
            _validate_production_secret("SECRET_KEY", self.SECRET_KEY)
            _validate_production_secret("INTERNAL_PROXY_SECRET", self.INTERNAL_PROXY_SECRET)

        return self


@lru_cache
def get_settings() -> Settings:
    """Return a cached application settings instance."""
    return Settings()


settings = get_settings()
