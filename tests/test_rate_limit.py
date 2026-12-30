import hashlib
import hmac
import threading
import time
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import uuid4

import pytest
from fastapi import Depends, FastAPI, Request
from fastapi.testclient import TestClient
from redis.exceptions import ConnectionError as RedisConnectionError

from app.api.v1.auth import get_current_user
from app.core import rate_limit
from app.core.config import settings
from app.core.redis_clients import set_rate_limit_redis_override


class FakeRateLimitRedis:
    """Thread-safe in-memory Redis stub executing the fixed-window Lua contract."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._counts: dict[str, tuple[int, float]] = {}
        self.now_ms: float = 1_000_000.0
        self.keys_seen: list[str] = []

    def advance_seconds(self, seconds: float) -> None:
        with self._lock:
            self.now_ms += seconds * 1000.0

    def eval(self, script: str, numkeys: int, key: str, window_ms: int):
        assert numkeys == 1
        assert "INCR" in script and "PEXPIRE" in script
        with self._lock:
            self.keys_seen.append(key)
            current, expires_at = self._counts.get(key, (0, 0.0))
            if current == 0 or self.now_ms >= expires_at:
                current = 1
                expires_at = self.now_ms + window_ms
            else:
                current += 1
            self._counts[key] = (current, expires_at)
            ttl_ms = max(1, int(expires_at - self.now_ms))
            return [current, ttl_ms]


@pytest.fixture
def fake_redis(monkeypatch):
    stub = FakeRateLimitRedis()
    set_rate_limit_redis_override(stub)
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", True)
    try:
        yield stub
    finally:
        set_rate_limit_redis_override(None)


def test_atomic_limit_enforces_threshold_retry_after_and_expiry(fake_redis):
    rule = rate_limit.RateLimitRule(bucket="auth:test", limit=2, window_seconds=60)
    rate_limit.enforce_rate_limit(rule, "ip:hash1")
    rate_limit.enforce_rate_limit(rule, "ip:hash1")

    with pytest.raises(Exception) as exc_info:
        rate_limit.enforce_rate_limit(rule, "ip:hash1")
    err = exc_info.value
    assert err.status_code == 429
    assert int(err.headers["Retry-After"]) >= 1

    # Window reset allows requests again.
    fake_redis.advance_seconds(61)
    rate_limit.enforce_rate_limit(rule, "ip:hash1")


def test_concurrent_requests_respect_exact_limit(fake_redis):
    rule = rate_limit.RateLimitRule(bucket="auth:conc", limit=5, window_seconds=60)
    allowed = 0
    rejected = 0
    lock = threading.Lock()

    def hit() -> None:
        nonlocal allowed, rejected
        try:
            rate_limit.enforce_rate_limit(rule, "ip:shared")
            with lock:
                allowed += 1
        except Exception as exc:
            if getattr(exc, "status_code", None) == 429:
                with lock:
                    rejected += 1
            else:
                raise

    threads = [threading.Thread(target=hit) for _ in range(12)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    assert allowed == 5
    assert rejected == 7


def test_redis_unavailable_fails_closed_with_503_not_429(monkeypatch):
    failing = Mock()
    failing.eval.side_effect = RedisConnectionError("redis://:secret@internal:6379/0")
    set_rate_limit_redis_override(failing)
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", True)
    try:
        rule = rate_limit.RATE_LIMIT_RULES["login"]
        with pytest.raises(Exception) as exc_info:
            rate_limit.enforce_rate_limit(rule, "ip:test")
        assert exc_info.value.status_code == 503
    finally:
        set_rate_limit_redis_override(None)


def test_missing_redis_client_fails_closed_with_503(monkeypatch):
    set_rate_limit_redis_override(None)
    monkeypatch.setattr(rate_limit, "get_rate_limit_redis", lambda: None)
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", True)
    with pytest.raises(Exception) as exc_info:
        rate_limit.enforce_rate_limit(rate_limit.RATE_LIMIT_RULES["register"], "ip:test")
    assert exc_info.value.status_code == 503


def test_client_identity_ignores_raw_xff_and_validates_hmac_signature(monkeypatch):
    secret = "test-internal-hmac-secret"
    monkeypatch.setattr(
        settings, "INTERNAL_PROXY_SECRET", SimpleNamespace(get_secret_value=lambda: secret)
    )

    # Raw X-Forwarded-For without valid HMAC signature must be ignored.
    def make_req(headers: dict[str, str], client_host: str = "10.0.0.5") -> Request:
        scope = {
            "type": "http",
            "method": "POST",
            "path": "/api/v1/auth/login",
            "headers": [(k.lower().encode(), v.encode()) for k, v in headers.items()],
            "client": (client_host, 12345),
        }
        return Request(scope)

    id_spoofed_a = rate_limit.resolve_trusted_client_identity(
        make_req({"X-Forwarded-For": "1.2.3.4", "X-Real-IP": "1.2.3.4"})
    )
    id_spoofed_b = rate_limit.resolve_trusted_client_identity(
        make_req({"X-Forwarded-For": "5.6.7.8", "X-Real-IP": "5.6.7.8"})
    )
    assert id_spoofed_a == id_spoofed_b
    assert "1.2.3.4" not in id_spoofed_a
    assert "10.0.0.5" not in id_spoofed_a

    # Valid signed BFF identity header produces distinct hashed identity.
    now_ts = int(time.time())
    client_ip = "203.0.113.42"
    sig = hmac.new(secret.encode(), f"{now_ts}:{client_ip}".encode(), hashlib.sha256).hexdigest()
    trusted = rate_limit.resolve_trusted_client_identity(
        make_req(
            {
                "X-UvPilot-Client-IP": client_ip,
                "X-UvPilot-Client-TS": str(now_ts),
                "X-UvPilot-Client-Sig": sig,
            }
        ),
        now_epoch=now_ts,
    )
    assert trusted.startswith("ip:")
    assert client_ip not in trusted

    # Stale timestamp or bad signature falls back to peer.
    stale_ts = now_ts - 120
    stale_sig = hmac.new(
        secret.encode(), f"{stale_ts}:{client_ip}".encode(), hashlib.sha256
    ).hexdigest()
    fallback = rate_limit.resolve_trusted_client_identity(
        make_req(
            {
                "X-UvPilot-Client-IP": client_ip,
                "X-UvPilot-Client-TS": str(stale_ts),
                "X-UvPilot-Client-Sig": stale_sig,
            }
        ),
        now_epoch=now_ts,
    )
    assert fallback.startswith("peer:")


def test_user_and_auth_dependencies_isolate_subjects_and_hide_identity_in_logs(
    fake_redis,
    caplog,
):
    app = FastAPI()
    user_a = SimpleNamespace(id=uuid4(), email="alice@example.com")
    user_b = SimpleNamespace(id=uuid4(), email="bob@example.com")

    @app.post("/auth-hit", dependencies=[Depends(rate_limit.rate_limit_auth("register"))])
    def auth_hit():
        return {"ok": True}

    @app.post("/invite-hit", dependencies=[Depends(rate_limit.rate_limit_user("invitations"))])
    def invite_hit():
        return {"ok": True}

    client = TestClient(app)
    with caplog.at_level("WARNING", logger="app.core.rate_limit"):
        for _ in range(5):
            assert client.post("/auth-hit").status_code == 200
        blocked = client.post("/auth-hit")
        assert blocked.status_code == 429
        assert int(blocked.headers["Retry-After"]) >= 1

        app.dependency_overrides[get_current_user] = lambda: user_a
        for _ in range(10):
            assert client.post("/invite-hit").status_code == 200
        assert client.post("/invite-hit").status_code == 429

        # User B is isolated from User A.
        app.dependency_overrides[get_current_user] = lambda: user_b
        assert client.post("/invite-hit").status_code == 200

    assert "alice@example.com" not in caplog.text
    assert "bob@example.com" not in caplog.text
    assert str(user_a.id) not in caplog.text
    assert all(str(user_a.id) not in k for k in fake_redis.keys_seen)
