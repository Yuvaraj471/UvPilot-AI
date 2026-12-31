import hashlib
import hmac
import ipaddress
import math
import time
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from redis.exceptions import RedisError

from app.core.config import settings
from app.core.logging import get_logger
from app.core.redis_clients import get_rate_limit_redis
from app.models.user import User

logger = get_logger(__name__)

# Single-round-trip atomic fixed-window increment + expiry + remaining TTL lookup.
_FIXED_WINDOW_LUA = """
local current = redis.call("INCR", KEYS[1])
if current == 1 then
    redis.call("PEXPIRE", KEYS[1], ARGV[1])
end
local ttl_ms = redis.call("PTTL", KEYS[1])
if ttl_ms < 0 then
    redis.call("PEXPIRE", KEYS[1], ARGV[1])
    ttl_ms = tonumber(ARGV[1])
end
return {current, ttl_ms}
"""

PROXY_CLIENT_IP_HEADER = "x-uvpilot-client-ip"
PROXY_CLIENT_TS_HEADER = "x-uvpilot-client-ts"
PROXY_CLIENT_SIG_HEADER = "x-uvpilot-client-sig"
MAX_PROXY_SIGNATURE_SKEW_SECONDS = 60


@dataclass(frozen=True, slots=True)
class RateLimitRule:
    bucket: str
    limit: int
    window_seconds: int


RATE_LIMIT_RULES: dict[str, RateLimitRule] = {
    "login": RateLimitRule(bucket="auth:login", limit=10, window_seconds=300),
    "register": RateLimitRule(bucket="auth:register", limit=5, window_seconds=900),
    "google": RateLimitRule(bucket="auth:google", limit=10, window_seconds=300),
    "verify_email": RateLimitRule(bucket="auth:verify-email", limit=10, window_seconds=600),
    "resend_verification": RateLimitRule(
        bucket="auth:resend-verification",
        limit=5,
        window_seconds=900,
    ),
    "forgot_password": RateLimitRule(bucket="auth:forgot-password", limit=5, window_seconds=900),
    "reset_password": RateLimitRule(bucket="auth:reset-password", limit=10, window_seconds=900),
    "change_password": RateLimitRule(bucket="auth:change-password", limit=5, window_seconds=900),
    "invitations": RateLimitRule(bucket="invitations", limit=10, window_seconds=300),
    "ai_insights_requests": RateLimitRule(
        bucket="ai:insights:requests",
        limit=20,
        window_seconds=60,
    ),
    "specialized_agent_requests": RateLimitRule(
        bucket="ai:agents:requests",
        limit=20,
        window_seconds=60,
    ),
}


class RateLimitExceededError(Exception):
    def __init__(self, retry_after_seconds: int) -> None:
        self.retry_after_seconds = max(1, int(retry_after_seconds))
        super().__init__("Rate limit exceeded.")


class RateLimiterUnavailableError(Exception):
    pass


def _hash_identity(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:32]


def _normalize_ip(candidate: str | None) -> str | None:
    if not candidate:
        return None
    stripped = candidate.strip()
    if not stripped or len(stripped) > 64:
        return None
    try:
        return str(ipaddress.ip_address(stripped))
    except ValueError:
        return None


def resolve_trusted_client_identity(
    request: Request,
    *,
    now_epoch: float | None = None,
) -> str:
    """Resolve client identity without trusting raw X-Forwarded-For / X-Real-IP headers.

    Accepts X-UvPilot-Client-IP only when accompanied by a valid HMAC-SHA256 signature
    and fresh timestamp signed with INTERNAL_PROXY_SECRET. Falls back safely to the
    immediate peer address (or 'direct') and always hashes before Redis key storage.
    """

    secret_obj = settings.INTERNAL_PROXY_SECRET
    if secret_obj is not None:
        secret = secret_obj.get_secret_value()
        raw_ip = request.headers.get(PROXY_CLIENT_IP_HEADER)
        raw_ts = request.headers.get(PROXY_CLIENT_TS_HEADER)
        raw_sig = request.headers.get(PROXY_CLIENT_SIG_HEADER)
        normalized_ip = _normalize_ip(raw_ip)

        if secret and normalized_ip and raw_ts and raw_sig:
            try:
                ts = int(raw_ts.strip())
            except ValueError:
                ts = -1
            current = int(now_epoch if now_epoch is not None else time.time())
            sig_candidate = raw_sig.strip().lower()
            if (
                ts > 0
                and abs(current - ts) <= MAX_PROXY_SIGNATURE_SKEW_SECONDS
                and len(sig_candidate) == 64
            ):
                message = f"{ts}:{normalized_ip}".encode("ascii")
                expected_sig = hmac.new(
                    secret.encode("utf-8"),
                    message,
                    hashlib.sha256,
                ).hexdigest()
                if hmac.compare_digest(sig_candidate, expected_sig):
                    return f"ip:{_hash_identity(normalized_ip)}"

    peer_host = _normalize_ip(request.client.host if request.client else None)
    if peer_host is not None:
        return f"peer:{_hash_identity(peer_host)}"
    return f"fallback:{_hash_identity('direct')}"


def check_atomic_limit(key: str, *, limit: int, window_seconds: int) -> None:
    """Atomically increment a Redis rate-limit counter; fail closed if unavailable."""

    client = get_rate_limit_redis()
    if client is None:
        logger.error(
            "Rate limiter Redis client is not configured.",
            extra={"error_code": "rate_limit_unavailable"},
        )
        raise RateLimiterUnavailableError("Rate limiter backend unavailable.")

    window_ms = max(1, int(window_seconds)) * 1000
    try:
        result = client.eval(_FIXED_WINDOW_LUA, 1, key, window_ms)
        count = int(result[0])
        ttl_ms = int(result[1])
    except (RedisError, OSError, TimeoutError, ValueError, TypeError, IndexError) as exc:
        logger.error(
            "Rate limiter backend error (error_type=%s).",
            type(exc).__name__,
            extra={
                "error_type": type(exc).__name__,
                "error_code": "rate_limit_unavailable",
            },
        )
        raise RateLimiterUnavailableError("Rate limiter backend unavailable.") from exc

    if count > limit:
        retry_after = max(1, math.ceil(ttl_ms / 1000))
        raise RateLimitExceededError(retry_after_seconds=retry_after)


def enforce_rate_limit(rule: RateLimitRule, subject_key: str) -> None:
    """Enforce a named rate-limit rule when RATE_LIMIT_ENABLED is true."""

    if not settings.RATE_LIMIT_ENABLED:
        return

    redis_key = f"rl:v1:{rule.bucket}:{subject_key}"
    try:
        check_atomic_limit(
            redis_key,
            limit=rule.limit,
            window_seconds=rule.window_seconds,
        )
    except RateLimitExceededError as exc:
        logger.warning(
            "Rate limit exceeded (bucket=%s).",
            rule.bucket,
            extra={"error_code": "rate_limit_exceeded"},
        )
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                f"Too many requests. Please wait {exc.retry_after_seconds} "
                "seconds before trying again."
            ),
            headers={"Retry-After": str(exc.retry_after_seconds)},
        ) from exc
    except RateLimiterUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Request protection service is temporarily unavailable. Please try again later.",
        ) from exc


def rate_limit_auth(rule_name: str):
    """FastAPI dependency enforcing distributed IP-hashed rate limiting on auth routes."""

    rule = RATE_LIMIT_RULES[rule_name]

    def _dependency(request: Request) -> None:
        subject = resolve_trusted_client_identity(request)
        enforce_rate_limit(rule, subject)

    return _dependency


def rate_limit_user(rule_name: str):
    """FastAPI dependency enforcing distributed per-user rate limiting on authenticated routes."""

    from app.api.v1.auth import get_current_user

    rule = RATE_LIMIT_RULES[rule_name]

    def _dependency(
        current_user: Annotated[User, Depends(get_current_user)],
    ) -> None:
        subject = f"user:{_hash_identity(str(current_user.id))}"
        enforce_rate_limit(rule, subject)

    return _dependency
