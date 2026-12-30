import hashlib
import json
import math
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ValidationError
from redis.exceptions import RedisError

from app.core.config import settings
from app.core.logging import get_logger
from app.core.redis_clients import get_ai_cache_redis, get_rate_limit_redis
from app.schemas.agent import AgentAnalysisResponse

logger = get_logger(__name__)

# Atomically checks and increments org-minute, optional user-minute, and org-daily
# UTC counters without leaving partial increments on rejection.
# KEYS: [org_min_key, org_day_key, (optional) user_min_key]
# ARGV: [org_min_limit, org_min_ttl_ms, org_day_limit, org_day_ttl_ms,
#        user_min_limit, user_min_ttl_ms]
_AI_QUOTA_LUA = """
local org_min_limit = tonumber(ARGV[1])
local org_min_ttl = tonumber(ARGV[2])
local org_day_limit = tonumber(ARGV[3])
local org_day_ttl = tonumber(ARGV[4])
local has_user = #KEYS >= 3
local user_min_limit = tonumber(ARGV[5])
local user_min_ttl = tonumber(ARGV[6])

local org_min = tonumber(redis.call("GET", KEYS[1]) or "0")
if org_min >= org_min_limit then
    local ttl = redis.call("PTTL", KEYS[1])
    if ttl < 0 then ttl = org_min_ttl end
    return {0, "org_minute", ttl}
end

local org_day = tonumber(redis.call("GET", KEYS[2]) or "0")
if org_day >= org_day_limit then
    local ttl = redis.call("PTTL", KEYS[2])
    if ttl < 0 then ttl = org_day_ttl end
    return {0, "org_daily", ttl}
end

if has_user then
    local user_min = tonumber(redis.call("GET", KEYS[3]) or "0")
    if user_min >= user_min_limit then
        local ttl = redis.call("PTTL", KEYS[3])
        if ttl < 0 then ttl = user_min_ttl end
        return {0, "user_minute", ttl}
    end
end

local next_org_min = redis.call("INCR", KEYS[1])
if next_org_min == 1 or redis.call("PTTL", KEYS[1]) < 0 then
    redis.call("PEXPIRE", KEYS[1], org_min_ttl)
end

local next_org_day = redis.call("INCR", KEYS[2])
if next_org_day == 1 or redis.call("PTTL", KEYS[2]) < 0 then
    redis.call("PEXPIRE", KEYS[2], org_day_ttl)
end

if has_user then
    local next_user_min = redis.call("INCR", KEYS[3])
    if next_user_min == 1 or redis.call("PTTL", KEYS[3]) < 0 then
        redis.call("PEXPIRE", KEYS[3], user_min_ttl)
    end
end

return {1, "ok", 0}
"""


class AIInsightsUsageResponse(BaseModel):
    """Organization-scoped daily AI Insights usage counts without sensitive data."""

    organization_id: UUID
    date: str
    generations: int = 0
    cache_hits: int = 0
    cache_misses: int = 0
    quota_rejections: int = 0
    last_generated_at: str | None = None
    last_cache_hit_at: str | None = None
    daily_limit: int


class AIQuotaExceededError(Exception):
    """Raised when an organization or user AI generation quota is exceeded."""

    def __init__(self, *, scope: str, retry_after_seconds: int) -> None:
        self.scope = scope
        self.retry_after_seconds = max(1, int(retry_after_seconds))
        super().__init__(
            f"AI insights quota exceeded ({scope}). "
            f"Please wait {self.retry_after_seconds} seconds before trying again."
        )


class AIQuotaUnavailableError(Exception):
    """Raised when the protected quota Redis backend is unavailable."""


def build_insights_cache_key(
    *,
    organization_id: UUID,
    start_date: str,
    end_date: str,
    analytics_payload: dict[str, Any],
) -> tuple[str, str]:
    """Build deterministic, org-isolated cache key and SHA-256 analytics context hash."""

    canonical_json = json.dumps(
        analytics_payload,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=True,
    )
    analytics_hash = hashlib.sha256(canonical_json.encode("utf-8")).hexdigest()
    key = f"ai:insights:v1:{organization_id}:{start_date}:{end_date}:{analytics_hash}"
    return key, analytics_hash


def _seconds_until_next_utc_midnight(now: datetime) -> int:
    utc_now = now.astimezone(UTC)
    next_midnight = (utc_now + timedelta(days=1)).replace(
        hour=0,
        minute=0,
        second=0,
        microsecond=0,
    )
    return max(1, math.ceil((next_midnight - utc_now).total_seconds()))


def _usage_key(organization_id: UUID, date_str: str) -> str:
    return f"ai:usage:v1:{organization_id}:{date_str}"


def _record_usage_event(
    organization_id: UUID,
    field: str,
    *,
    timestamp_field: str | None = None,
    now: datetime | None = None,
) -> None:
    """Best-effort atomic usage counter update on the protected Redis instance."""

    client = get_rate_limit_redis()
    if client is None:
        return
    ts = (now or datetime.now(UTC)).astimezone(UTC)
    date_str = ts.strftime("%Y-%m-%d")
    key = _usage_key(organization_id, date_str)
    try:
        client.hincrby(key, field, 1)
        if timestamp_field is not None:
            client.hset(key, timestamp_field, ts.isoformat())
        client.expire(key, 60 * 60 * 24 * 35)
    except (RedisError, OSError, TimeoutError) as exc:
        logger.warning(
            "Unable to record AI usage counter (error_type=%s).",
            type(exc).__name__,
            extra={
                "error_type": type(exc).__name__,
                "organization_id": str(organization_id),
            },
        )


def get_cached_insights(
    *,
    cache_key: str,
    organization_id: UUID,
    now: datetime | None = None,
) -> AgentAnalysisResponse | None:
    """Read and strictly validate cached insights from the dedicated AI cache Redis."""

    if not settings.AI_CACHE_ENABLED:
        return None

    client = get_ai_cache_redis()
    if client is None:
        return None

    try:
        raw = client.get(cache_key)
    except (RedisError, OSError, TimeoutError) as exc:
        logger.warning(
            "AI cache read failed; continuing without cache (error_type=%s).",
            type(exc).__name__,
            extra={
                "error_type": type(exc).__name__,
                "organization_id": str(organization_id),
            },
        )
        return None

    if not raw:
        _record_usage_event(organization_id, "cache_misses", now=now)
        return None

    try:
        validated = AgentAnalysisResponse.model_validate_json(raw)
    except (ValidationError, ValueError, TypeError) as exc:
        logger.warning(
            "Corrupted AI cache entry evicted (error_type=%s).",
            type(exc).__name__,
            extra={
                "error_type": type(exc).__name__,
                "organization_id": str(organization_id),
            },
        )
        try:
            client.delete(cache_key)
        except (RedisError, OSError, TimeoutError):
            pass
        _record_usage_event(organization_id, "cache_misses", now=now)
        return None

    _record_usage_event(
        organization_id,
        "cache_hits",
        timestamp_field="last_cache_hit_at",
        now=now,
    )
    return validated


def store_cached_insights(
    *,
    cache_key: str,
    organization_id: UUID,
    insights: AgentAnalysisResponse,
    ttl_seconds: int | None = None,
) -> None:
    """Store a validated AI insights response with bounded TTL in the cache Redis."""

    if not settings.AI_CACHE_ENABLED:
        return

    client = get_ai_cache_redis()
    if client is None:
        return

    ttl = max(1, int(ttl_seconds or settings.AI_INSIGHTS_CACHE_TTL_SECONDS))
    try:
        client.set(cache_key, insights.model_dump_json(), ex=ttl)
    except (RedisError, OSError, TimeoutError) as exc:
        logger.warning(
            "AI cache write failed (error_type=%s).",
            type(exc).__name__,
            extra={
                "error_type": type(exc).__name__,
                "organization_id": str(organization_id),
            },
        )


def enforce_ai_quota(
    *,
    organization_id: UUID,
    user_id: UUID | None = None,
    now: datetime | None = None,
) -> None:
    """Enforce org-minute, user-minute, and org-UTC-daily quotas atomically."""

    if not settings.AI_QUOTA_ENABLED:
        return

    client = get_rate_limit_redis()
    if client is None:
        logger.error(
            "AI quota Redis client is not configured.",
            extra={
                "error_code": "ai_quota_unavailable",
                "organization_id": str(organization_id),
            },
        )
        raise AIQuotaUnavailableError("AI quota service is temporarily unavailable.")

    ts = (now or datetime.now(UTC)).astimezone(UTC)
    minute_bucket = ts.strftime("%Y%m%d%H%M")
    day_bucket = ts.strftime("%Y%m%d")

    org_min_key = f"ai:quota:v1:org:{organization_id}:min:{minute_bucket}"
    org_day_key = f"ai:quota:v1:org:{organization_id}:day:{day_bucket}"
    keys = [org_min_key, org_day_key]
    if user_id is not None:
        keys.append(f"ai:quota:v1:org:{organization_id}:user:{user_id}:min:{minute_bucket}")

    org_day_ttl_ms = _seconds_until_next_utc_midnight(ts) * 1000
    args = [
        settings.AI_ORG_PER_MINUTE_LIMIT,
        60_000,
        settings.AI_ORG_DAILY_LIMIT,
        org_day_ttl_ms,
        settings.AI_USER_PER_MINUTE_LIMIT,
        60_000,
    ]

    try:
        result = client.eval(_AI_QUOTA_LUA, len(keys), *keys, *args)
        allowed = int(result[0]) == 1
        scope = str(result[1])
        ttl_ms = int(result[2])
    except (RedisError, OSError, TimeoutError, ValueError, TypeError, IndexError) as exc:
        logger.error(
            "AI quota backend error (error_type=%s).",
            type(exc).__name__,
            extra={
                "error_type": type(exc).__name__,
                "error_code": "ai_quota_unavailable",
                "organization_id": str(organization_id),
            },
        )
        raise AIQuotaUnavailableError("AI quota service is temporarily unavailable.") from exc

    if not allowed:
        _record_usage_event(organization_id, "quota_rejections", now=ts)
        retry_after = max(1, math.ceil(ttl_ms / 1000))
        logger.warning(
            "AI insights quota exceeded (error_code=ai_quota_exceeded).",
            extra={
                "error_code": "ai_quota_exceeded",
                "organization_id": str(organization_id),
            },
        )
        raise AIQuotaExceededError(scope=scope, retry_after_seconds=retry_after)


def record_generation_success(
    *,
    organization_id: UUID,
    now: datetime | None = None,
) -> None:
    """Record a successful upstream Gemini generation for organization usage metrics."""

    _record_usage_event(
        organization_id,
        "generations",
        timestamp_field="last_generated_at",
        now=now,
    )


def get_organization_ai_usage(
    organization_id: UUID,
    *,
    now: datetime | None = None,
) -> AIInsightsUsageResponse:
    """Return safe daily usage counts for the caller's organization only."""

    ts = (now or datetime.now(UTC)).astimezone(UTC)
    date_str = ts.strftime("%Y-%m-%d")
    client = get_rate_limit_redis()
    data: dict[str, str] = {}
    if client is not None:
        try:
            raw = client.hgetall(_usage_key(organization_id, date_str))
            if isinstance(raw, dict):
                data = raw
        except (RedisError, OSError, TimeoutError) as exc:
            logger.warning(
                "Unable to read AI usage counters (error_type=%s).",
                type(exc).__name__,
                extra={
                    "error_type": type(exc).__name__,
                    "organization_id": str(organization_id),
                },
            )

    def _safe_int(name: str) -> int:
        try:
            return max(0, int(data.get(name, 0)))
        except (ValueError, TypeError):
            return 0

    return AIInsightsUsageResponse(
        organization_id=organization_id,
        date=date_str,
        generations=_safe_int("generations"),
        cache_hits=_safe_int("cache_hits"),
        cache_misses=_safe_int("cache_misses"),
        quota_rejections=_safe_int("quota_rejections"),
        last_generated_at=data.get("last_generated_at"),
        last_cache_hit_at=data.get("last_cache_hit_at"),
        daily_limit=settings.AI_ORG_DAILY_LIMIT,
    )
