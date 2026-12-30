from functools import lru_cache
from typing import Any

from redis import Redis

from app.core.config import settings

_rate_limit_redis_override: Any | None = None
_ai_cache_redis_override: Any | None = None


def _build_redis_client(url: str) -> Redis:
    timeout = settings.REDIS_SOCKET_TIMEOUT_SECONDS
    return Redis.from_url(
        url,
        decode_responses=True,
        socket_connect_timeout=timeout,
        socket_timeout=timeout,
        health_check_interval=30,
        retry_on_timeout=False,
    )


@lru_cache(maxsize=1)
def _cached_rate_limit_redis() -> Redis | None:
    if settings.RATE_LIMIT_REDIS_URL is None:
        return None
    raw = settings.RATE_LIMIT_REDIS_URL.get_secret_value().strip()
    if not raw:
        return None
    return _build_redis_client(raw)


@lru_cache(maxsize=1)
def _cached_ai_cache_redis() -> Redis | None:
    if settings.AI_CACHE_REDIS_URL is None:
        return None
    raw = settings.AI_CACHE_REDIS_URL.get_secret_value().strip()
    if not raw:
        return None
    return _build_redis_client(raw)


def get_rate_limit_redis() -> Any | None:
    """Return the dedicated rate-limit/quota Redis client (noeviction instance)."""

    if _rate_limit_redis_override is not None:
        return _rate_limit_redis_override
    return _cached_rate_limit_redis()


def get_ai_cache_redis() -> Any | None:
    """Return the dedicated AI analytics cache Redis client."""

    if _ai_cache_redis_override is not None:
        return _ai_cache_redis_override
    return _cached_ai_cache_redis()


def set_rate_limit_redis_override(client: Any | None) -> None:
    """Inject a test/mock Redis client for rate limiting and quotas."""

    global _rate_limit_redis_override
    _rate_limit_redis_override = client


def set_ai_cache_redis_override(client: Any | None) -> None:
    """Inject a test/mock Redis client for AI analytics caching."""

    global _ai_cache_redis_override
    _ai_cache_redis_override = client


def close_redis_clients() -> None:
    """Close pooled Redis connections safely during shutdown."""

    for cache_fn in (_cached_rate_limit_redis, _cached_ai_cache_redis):
        if cache_fn.cache_info().currsize > 0:
            client = cache_fn()
            if client is not None:
                try:
                    client.close()
                except Exception:
                    pass
        cache_fn.cache_clear()
