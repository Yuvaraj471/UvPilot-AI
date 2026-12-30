import json
import logging
import logging.config
import math
import re
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar, Token
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from app.core.config import settings

_REQUEST_ID_PATTERN = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
_request_id_ctx: ContextVar[str | None] = ContextVar("request_id", default=None)

# Explicit allowlist of non-sensitive structured context fields accepted in JSON logs.
ALLOWED_STRUCTURED_FIELDS: frozenset[str] = frozenset(
    {
        "http_method",
        "route_path",
        "status_code",
        "duration_ms",
        "organization_id",
        "workflow_id",
        "execution_id",
        "event_type",
        "action_name",
        "worker_id",
        "error_type",
        "error_code",
        "provider_status_code",
        "recovered_count",
        "claimed_count",
        "completed_count",
        "retried_count",
        "failed_count",
        "cancelled_count",
        "ownership_lost_count",
        "released_count",
    }
)


def is_valid_request_id(value: object) -> bool:
    """Return True only for short ASCII identifiers free of control characters."""

    return isinstance(value, str) and bool(_REQUEST_ID_PATTERN.fullmatch(value))


def get_request_id() -> str | None:
    """Return the active correlation request ID for the current execution context."""

    return _request_id_ctx.get()


def set_request_id(request_id: str) -> Token[str | None]:
    """Bind a validated request ID to the current execution context."""

    if not is_valid_request_id(request_id):
        raise ValueError("request_id must match ^[A-Za-z0-9._-]{1,64}$.")
    return _request_id_ctx.set(request_id)


def reset_request_id(token: Token[str | None]) -> None:
    """Restore the previous request ID context using its contextvars token."""

    _request_id_ctx.reset(token)


@contextmanager
def request_id_context(request_id: str) -> Iterator[str]:
    """Temporarily bind a validated request ID and always reset on exit."""

    token = set_request_id(request_id)
    try:
        yield request_id
    finally:
        reset_request_id(token)


def _coerce_safe_value(value: Any) -> tuple[bool, str | int | float | bool | None]:
    """Accept only non-sensitive primitive scalar values (and UUIDs as strings)."""

    if value is None or isinstance(value, (bool, int)):
        return True, value
    if isinstance(value, float):
        return (True, value) if math.isfinite(value) else (False, None)
    if isinstance(value, UUID):
        return True, str(value)
    if isinstance(value, str):
        return True, value
    return False, None


class JsonLogFormatter(logging.Formatter):
    """Standard-library JSON formatter emitting single-line structured log records.

    Never serializes arbitrary LogRecord attributes, exception objects,
    tracebacks, or nested dicts/lists.
    """

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.fromtimestamp(record.created, tz=UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }

        request_id = get_request_id()
        if request_id is not None and is_valid_request_id(request_id):
            payload["request_id"] = request_id

        record_dict = record.__dict__
        for field_name in sorted(ALLOWED_STRUCTURED_FIELDS):
            if field_name in payload or field_name not in record_dict:
                continue
            ok, coerced = _coerce_safe_value(record_dict[field_name])
            if ok:
                payload[field_name] = coerced

        return json.dumps(payload, ensure_ascii=True, separators=(",", ":"))


def setup_logging(
    *,
    log_level: str | None = None,
    log_format: str | None = None,
) -> None:
    """Configure application-wide logging using text (default) or JSON format."""

    resolved_level = (log_level or settings.LOG_LEVEL).upper().strip()
    resolved_format = (log_format or settings.LOG_FORMAT).lower().strip()

    if resolved_format not in {"text", "json"}:
        raise ValueError("LOG_FORMAT must be one of: json, text")

    formatter_name = "json" if resolved_format == "json" else "standard"

    logging_config = {
        "version": 1,
        "disable_existing_loggers": False,
        "formatters": {
            "standard": {
                "format": "%(asctime)s | %(levelname)s | %(name)s | %(message)s",
                "datefmt": "%Y-%m-%d %H:%M:%S",
            },
            "json": {
                "()": "app.core.logging.JsonLogFormatter",
            },
        },
        "handlers": {
            "console": {
                "class": "logging.StreamHandler",
                "level": resolved_level,
                "formatter": formatter_name,
            }
        },
        "root": {
            "level": resolved_level,
            "handlers": ["console"],
        },
    }

    logging.config.dictConfig(logging_config)


def get_logger(name: str) -> logging.Logger:
    """Return a named application logger."""

    return logging.getLogger(name)
