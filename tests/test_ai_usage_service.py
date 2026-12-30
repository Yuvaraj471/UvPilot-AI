import threading
from datetime import UTC, date, datetime
from unittest.mock import Mock
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from redis.exceptions import ConnectionError as RedisConnectionError

from app.api.v1.auth import get_current_user
from app.core.config import settings
from app.core.database import get_db
from app.core.llm import AIProviderUnavailableError
from app.core.redis_clients import set_ai_cache_redis_override, set_rate_limit_redis_override
from app.main import app
from app.schemas.agent import AgentAnalysisResponse
from app.schemas.analytics import (
    BusinessAnalyticsResponse,
    LeadAnalyticsResponse,
    ProjectAnalyticsResponse,
    TaskAnalyticsResponse,
)
from app.services import ai_usage_service, business_insights_service


class FakeQuotaRedis:
    """Thread-safe Redis stub supporting eval (Lua quota), hincrby, hset, hgetall, expire."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._ints: dict[str, int] = {}
        self._hashes: dict[str, dict[str, str]] = {}

    def eval(self, script: str, numkeys: int, *keys_and_args):
        keys = keys_and_args[:numkeys]
        args = keys_and_args[numkeys:]
        org_min_limit = int(args[0])
        org_day_limit = int(args[2])
        user_min_limit = int(args[4])
        has_user = len(keys) >= 3

        with self._lock:
            org_min_k, org_day_k = keys[0], keys[1]
            if self._ints.get(org_min_k, 0) >= org_min_limit:
                return [0, "org_minute", 60_000]
            if self._ints.get(org_day_k, 0) >= org_day_limit:
                return [0, "org_daily", 3_600_000]
            if has_user and self._ints.get(keys[2], 0) >= user_min_limit:
                return [0, "user_minute", 60_000]

            self._ints[org_min_k] = self._ints.get(org_min_k, 0) + 1
            self._ints[org_day_k] = self._ints.get(org_day_k, 0) + 1
            if has_user:
                self._ints[keys[2]] = self._ints.get(keys[2], 0) + 1
            return [1, "ok", 0]

    def hincrby(self, key: str, field: str, amount: int = 1) -> int:
        with self._lock:
            h = self._hashes.setdefault(key, {})
            val = int(h.get(field, "0")) + amount
            h[field] = str(val)
            return val

    def hset(self, key: str, field: str, value: str) -> None:
        with self._lock:
            self._hashes.setdefault(key, {})[field] = value

    def hgetall(self, key: str) -> dict[str, str]:
        with self._lock:
            return dict(self._hashes.get(key, {}))

    def expire(self, key: str, ttl: int) -> None:
        return None


class FakeCacheRedis:
    """Thread-safe Redis stub for AI analytics caching with TTL tracking."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.store: dict[str, str] = {}
        self.ttls: dict[str, int] = {}

    def get(self, key: str) -> str | None:
        with self._lock:
            return self.store.get(key)

    def set(self, key: str, value: str, ex: int | None = None) -> None:
        with self._lock:
            self.store[key] = value
            if ex is not None:
                self.ttls[key] = ex

    def delete(self, key: str) -> None:
        with self._lock:
            self.store.pop(key, None)
            self.ttls.pop(key, None)


def _sample_analytics(total_leads: int = 5, org_id=None) -> BusinessAnalyticsResponse:
    return BusinessAnalyticsResponse(
        organization_id=org_id or uuid4(),
        start_date=date(2026, 12, 1),
        end_date=date(2026, 12, 29),
        financial=[],
        leads=LeadAnalyticsResponse(
            total_leads=total_leads,
            converted_leads=1,
            conversion_rate=20.0,
        ),
        projects=ProjectAnalyticsResponse(
            total_projects=2,
            active_projects=1,
            completed_projects=1,
            overdue_projects=0,
        ),
        tasks=TaskAnalyticsResponse(
            total_tasks=4,
            completed_tasks=1,
            pending_tasks=3,
            overdue_tasks=0,
        ),
    )


def _sample_insights(summary: str = "Solid month") -> AgentAnalysisResponse:
    return AgentAnalysisResponse(
        summary=summary,
        findings=["Revenue steady"],
        recommendations=["Follow up on qualified leads"],
        confidence=0.85,
    )


@pytest.fixture
def ai_redis(monkeypatch):
    quota = FakeQuotaRedis()
    cache = FakeCacheRedis()
    set_rate_limit_redis_override(quota)
    set_ai_cache_redis_override(cache)
    monkeypatch.setattr(settings, "AI_QUOTA_ENABLED", True)
    monkeypatch.setattr(settings, "AI_CACHE_ENABLED", True)
    monkeypatch.setattr(settings, "AI_ORG_PER_MINUTE_LIMIT", 10)
    monkeypatch.setattr(settings, "AI_USER_PER_MINUTE_LIMIT", 5)
    monkeypatch.setattr(settings, "AI_ORG_DAILY_LIMIT", 50)
    monkeypatch.setattr(settings, "AI_INSIGHTS_CACHE_TTL_SECONDS", 900)
    try:
        yield quota, cache
    finally:
        set_rate_limit_redis_override(None)
        set_ai_cache_redis_override(None)


def test_cache_key_format_org_isolation_and_context_sensitivity():
    org_a = uuid4()
    org_b = uuid4()
    payload_1 = _sample_analytics(total_leads=5).model_dump(mode="json")
    payload_2 = _sample_analytics(total_leads=6).model_dump(mode="json")

    key_a1, hash_1 = ai_usage_service.build_insights_cache_key(
        organization_id=org_a,
        start_date="2026-12-01",
        end_date="2026-12-29",
        analytics_payload=payload_1,
    )
    key_b1, _ = ai_usage_service.build_insights_cache_key(
        organization_id=org_b,
        start_date="2026-12-01",
        end_date="2026-12-29",
        analytics_payload=payload_1,
    )
    key_a2, hash_2 = ai_usage_service.build_insights_cache_key(
        organization_id=org_a,
        start_date="2026-12-01",
        end_date="2026-12-29",
        analytics_payload=payload_2,
    )

    assert key_a1.startswith(f"ai:insights:v1:{org_a}:2026-12-01:2026-12-29:")
    assert key_a1 != key_b1
    assert key_a1 != key_a2
    assert hash_1 != hash_2


def test_cache_hit_skips_gemini_and_quota_and_tracks_usage(ai_redis, monkeypatch):
    quota, cache = ai_redis
    org_id = uuid4()
    user_id = uuid4()
    agent_mock = Mock(return_value=_sample_insights())
    monkeypatch.setattr(
        business_insights_service,
        "get_business_analytics",
        lambda **kwargs: _sample_analytics(5, org_id=org_id),
    )
    monkeypatch.setattr(business_insights_service, "run_insights_agent", agent_mock)

    first = business_insights_service.generate_business_insights(
        db=Mock(),
        organization_id=org_id,
        start_date=date(2026, 12, 1),
        end_date=date(2026, 12, 29),
        user_id=user_id,
    )
    second = business_insights_service.generate_business_insights(
        db=Mock(),
        organization_id=org_id,
        start_date=date(2026, 12, 1),
        end_date=date(2026, 12, 29),
        user_id=user_id,
    )

    assert first.insights.summary == "Solid month"
    assert second.insights.summary == "Solid month"
    assert agent_mock.call_count == 1
    assert list(cache.ttls.values()) == [900]

    usage = ai_usage_service.get_organization_ai_usage(org_id)
    assert usage.generations == 1
    assert usage.cache_hits == 1
    assert usage.cache_misses == 1
    assert usage.quota_rejections == 0
    assert usage.last_generated_at is not None
    assert usage.last_cache_hit_at is not None


def test_corrupted_cache_evicted_and_gemini_failure_never_caches(ai_redis, monkeypatch):
    _, cache = ai_redis
    org_id = uuid4()
    analytics = _sample_analytics(5)
    cache_key, _ = ai_usage_service.build_insights_cache_key(
        organization_id=org_id,
        start_date="2026-12-01",
        end_date="2026-12-29",
        analytics_payload=analytics.model_dump(mode="json"),
    )
    cache.store[cache_key] = "{corrupted json"

    monkeypatch.setattr(
        business_insights_service,
        "get_business_analytics",
        lambda **kwargs: analytics,
    )
    monkeypatch.setattr(
        business_insights_service,
        "run_insights_agent",
        Mock(side_effect=AIProviderUnavailableError()),
    )

    with pytest.raises(AIProviderUnavailableError):
        business_insights_service.generate_business_insights(
            db=Mock(),
            organization_id=org_id,
            start_date=date(2026, 12, 1),
            end_date=date(2026, 12, 29),
            user_id=uuid4(),
        )

    assert cache_key not in cache.store


def test_org_minute_user_minute_daily_and_concurrent_quotas(ai_redis, monkeypatch):
    org_id = uuid4()
    other_org = uuid4()
    user_1 = uuid4()
    user_2 = uuid4()
    fixed_now = datetime(2026, 12, 29, 10, 0, 0, tzinfo=UTC)

    # User limit: 5/min.
    for _ in range(5):
        ai_usage_service.enforce_ai_quota(
            organization_id=org_id,
            user_id=user_1,
            now=fixed_now,
        )
    with pytest.raises(ai_usage_service.AIQuotaExceededError) as exc_user:
        ai_usage_service.enforce_ai_quota(
            organization_id=org_id,
            user_id=user_1,
            now=fixed_now,
        )
    assert exc_user.value.scope == "user_minute"

    # Org limit: 10/min (user_2 can consume remaining 5).
    for _ in range(5):
        ai_usage_service.enforce_ai_quota(
            organization_id=org_id,
            user_id=user_2,
            now=fixed_now,
        )
    with pytest.raises(ai_usage_service.AIQuotaExceededError) as exc_org:
        ai_usage_service.enforce_ai_quota(
            organization_id=org_id,
            user_id=user_2,
            now=fixed_now,
        )
    assert exc_org.value.scope == "org_minute"

    # Other org is isolated.
    ai_usage_service.enforce_ai_quota(
        organization_id=other_org,
        user_id=user_1,
        now=fixed_now,
    )

    # Daily quota test with tight cap and concurrency.
    monkeypatch.setattr(settings, "AI_ORG_PER_MINUTE_LIMIT", 100)
    monkeypatch.setattr(settings, "AI_USER_PER_MINUTE_LIMIT", 100)
    monkeypatch.setattr(settings, "AI_ORG_DAILY_LIMIT", 3)
    daily_org = uuid4()
    allowed = 0
    rejected = 0
    lock = threading.Lock()

    def attempt() -> None:
        nonlocal allowed, rejected
        try:
            ai_usage_service.enforce_ai_quota(
                organization_id=daily_org,
                user_id=uuid4(),
                now=fixed_now,
            )
            with lock:
                allowed += 1
        except ai_usage_service.AIQuotaExceededError:
            with lock:
                rejected += 1

    threads = [threading.Thread(target=attempt) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    assert allowed == 3
    assert rejected == 5


def test_quota_redis_failure_fails_closed_with_503(monkeypatch):
    failing = Mock()
    failing.eval.side_effect = RedisConnectionError("redis down")
    set_rate_limit_redis_override(failing)
    monkeypatch.setattr(settings, "AI_QUOTA_ENABLED", True)
    try:
        with pytest.raises(ai_usage_service.AIQuotaUnavailableError):
            ai_usage_service.enforce_ai_quota(organization_id=uuid4(), user_id=uuid4())
    finally:
        set_rate_limit_redis_override(None)


def test_insights_endpoint_maps_quota_429_and_503_and_exposes_org_usage(ai_redis, monkeypatch):
    from app.api.dependencies import get_current_organization_membership

    org_id = uuid4()
    user_id = uuid4()
    membership = Mock(organization_id=org_id, role="owner")
    user = Mock(id=user_id)

    app.dependency_overrides[get_db] = lambda: Mock()
    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[get_current_organization_membership] = lambda: membership
    client = TestClient(app)
    try:
        usage_resp = client.get(
            "/api/v1/analytics/insights/usage",
            headers={"X-Organization-ID": str(org_id)},
        )
        assert usage_resp.status_code == 200
        assert usage_resp.json()["organization_id"] == str(org_id)
        assert usage_resp.json()["daily_limit"] == 50

        monkeypatch.setattr(
            business_insights_service,
            "get_business_analytics",
            lambda **kwargs: _sample_analytics(5),
        )
        monkeypatch.setattr(
            business_insights_service,
            "enforce_ai_quota",
            Mock(
                side_effect=ai_usage_service.AIQuotaExceededError(
                    scope="user_minute", retry_after_seconds=45
                )
            ),
        )
        quota_resp = client.get(
            "/api/v1/analytics/insights?start_date=2026-12-01&end_date=2026-12-29",
            headers={"X-Organization-ID": str(org_id)},
        )
        assert quota_resp.status_code == 429
        assert quota_resp.headers["Retry-After"] == "45"

        monkeypatch.setattr(
            business_insights_service,
            "enforce_ai_quota",
            Mock(side_effect=ai_usage_service.AIQuotaUnavailableError("down")),
        )
        unavail_resp = client.get(
            "/api/v1/analytics/insights?start_date=2026-12-01&end_date=2026-12-29",
            headers={"X-Organization-ID": str(org_id)},
        )
        assert unavail_resp.status_code == 503
    finally:
        app.dependency_overrides.clear()
