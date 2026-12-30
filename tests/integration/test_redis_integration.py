import os
import threading
import time
from datetime import UTC, date, datetime
from unittest.mock import Mock
from uuid import uuid4

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from redis import Redis
from redis.exceptions import AuthenticationError
from redis.exceptions import ConnectionError as RedisConnectionError

from app.api.dependencies import get_current_organization_membership
from app.api.v1.auth import get_current_user
from app.core import rate_limit
from app.core.config import settings
from app.core.database import get_db
from app.core.redis_clients import set_ai_cache_redis_override, set_rate_limit_redis_override
from app.main import app as main_app
from app.schemas.agent import AgentAnalysisResponse
from app.schemas.analytics import (
    BusinessAnalyticsResponse,
    LeadAnalyticsResponse,
    ProjectAnalyticsResponse,
    TaskAnalyticsResponse,
)
from app.services import ai_usage_service, business_insights_service

RL_URL = os.getenv("TEST_RATE_LIMIT_REDIS_URL")
CACHE_URL = os.getenv("TEST_AI_CACHE_REDIS_URL")

pytestmark = pytest.mark.skipif(
    not RL_URL or not CACHE_URL,
    reason=(
        "TEST_RATE_LIMIT_REDIS_URL and TEST_AI_CACHE_REDIS_URL are required for live Redis tests"
    ),
)


def _sample_analytics(org_id, total_leads: int = 5) -> BusinessAnalyticsResponse:
    return BusinessAnalyticsResponse(
        organization_id=org_id,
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


def _sample_insights(summary: str = "Live Redis summary") -> AgentAnalysisResponse:
    return AgentAnalysisResponse(
        summary=summary,
        findings=["Metric stable"],
        recommendations=["Continue outreach"],
        confidence=0.9,
    )


@pytest.fixture
def live_redis(monkeypatch):
    rl_client = Redis.from_url(RL_URL, decode_responses=True, socket_timeout=2.0)
    cache_client = Redis.from_url(CACHE_URL, decode_responses=True, socket_timeout=2.0)
    rl_client.ping()
    cache_client.ping()

    set_rate_limit_redis_override(rl_client)
    set_ai_cache_redis_override(cache_client)
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", True)
    monkeypatch.setattr(settings, "AI_QUOTA_ENABLED", True)
    monkeypatch.setattr(settings, "AI_CACHE_ENABLED", True)
    monkeypatch.setattr(settings, "AI_ORG_PER_MINUTE_LIMIT", 10)
    monkeypatch.setattr(settings, "AI_USER_PER_MINUTE_LIMIT", 5)
    monkeypatch.setattr(settings, "AI_ORG_DAILY_LIMIT", 50)
    monkeypatch.setattr(settings, "AI_INSIGHTS_CACHE_TTL_SECONDS", 900)

    try:
        yield rl_client, cache_client
    finally:
        set_rate_limit_redis_override(None)
        set_ai_cache_redis_override(None)
        rl_client.close()
        cache_client.close()


def test_live_redis_auth_and_eviction_separation(live_redis):
    rl_client, cache_client = live_redis
    assert rl_client.ping() is True
    assert cache_client.ping() is True

    # If the disposable URL includes credentials, confirm unauthenticated PING fails.
    parsed_has_auth = "@" in (RL_URL or "")
    if parsed_has_auth:
        host_part = (RL_URL or "").split("@", 1)[1]
        no_auth = Redis.from_url(f"redis://{host_part}", decode_responses=True, socket_timeout=2.0)
        try:
            with pytest.raises((AuthenticationError, RedisConnectionError)):
                no_auth.ping()
        finally:
            no_auth.close()


def test_live_redis_atomic_rate_limit_expiry_and_concurrency(live_redis):
    rl_client, _ = live_redis
    prefix = uuid4().hex
    rule = rate_limit.RateLimitRule(bucket=f"test:{prefix}", limit=3, window_seconds=2)

    # Concurrent burst of 10 threads: exactly 3 allowed, 7 rejected with 429 + Retry-After.
    allowed = 0
    rejected = 0
    retry_afters: list[int] = []
    lock = threading.Lock()

    def hit():
        nonlocal allowed, rejected
        try:
            rate_limit.enforce_rate_limit(rule, f"subj:{prefix}")
            with lock:
                allowed += 1
        except Exception as exc:
            if getattr(exc, "status_code", None) == 429:
                with lock:
                    rejected += 1
                    retry_afters.append(int(exc.headers["Retry-After"]))
            else:
                raise

    threads = [threading.Thread(target=hit) for _ in range(10)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    assert allowed == 3
    assert rejected == 7
    assert all(val >= 1 for val in retry_afters)

    # Wait for real Redis PEXPIRE window to elapse.
    time.sleep(2.2)
    rate_limit.enforce_rate_limit(rule, f"subj:{prefix}")
    rl_client.delete(f"rl:v1:{rule.bucket}:subj:{prefix}")


def test_live_redis_user_and_org_isolation_and_fail_closed_503(live_redis):
    _, _ = live_redis
    app = FastAPI()
    user_a = Mock(id=uuid4(), email="a@example.com")
    user_b = Mock(id=uuid4(), email="b@example.com")

    @app.post("/invite", dependencies=[Depends(rate_limit.rate_limit_user("invitations"))])
    def invite():
        return {"ok": True}

    client = TestClient(app)
    app.dependency_overrides[get_current_user] = lambda: user_a
    for _ in range(10):
        assert client.post("/invite").status_code == 200
    assert client.post("/invite").status_code == 429

    # User B unaffected.
    app.dependency_overrides[get_current_user] = lambda: user_b
    assert client.post("/invite").status_code == 200

    # Redis outage -> HTTP 503 (never 429).
    broken = Redis.from_url("redis://127.0.0.1:1/0", socket_connect_timeout=0.5, socket_timeout=0.5)
    set_rate_limit_redis_override(broken)
    try:
        resp = client.post("/invite")
        assert resp.status_code == 503
    finally:
        broken.close()


def test_live_redis_ai_quotas_cache_invalidation_and_request_frequency(live_redis, monkeypatch):
    rl_client, cache_client = live_redis
    org_a = uuid4()
    org_b = uuid4()
    user_a = uuid4()
    user_b = uuid4()
    fixed_now = datetime.now(UTC)

    # Cache hit skips Gemini & quota, context change invalidates, cross-org isolated.
    leads_state = {"count": 5}
    agent_mock = Mock(return_value=_sample_insights())
    monkeypatch.setattr(
        business_insights_service,
        "get_business_analytics",
        lambda **kwargs: _sample_analytics(kwargs["organization_id"], leads_state["count"]),
    )
    monkeypatch.setattr(business_insights_service, "run_insights_agent", agent_mock)

    business_insights_service.generate_business_insights(
        db=Mock(),
        organization_id=org_a,
        start_date=date(2026, 12, 1),
        end_date=date(2026, 12, 29),
        user_id=user_a,
    )
    business_insights_service.generate_business_insights(
        db=Mock(),
        organization_id=org_a,
        start_date=date(2026, 12, 1),
        end_date=date(2026, 12, 29),
        user_id=user_a,
    )
    assert agent_mock.call_count == 1

    # Different org cannot reuse org_a cache even with identical analytics count.
    business_insights_service.generate_business_insights(
        db=Mock(),
        organization_id=org_b,
        start_date=date(2026, 12, 1),
        end_date=date(2026, 12, 29),
        user_id=user_b,
    )
    assert agent_mock.call_count == 2

    # Changed analytics context invalidates cache key.
    leads_state["count"] = 6
    business_insights_service.generate_business_insights(
        db=Mock(),
        organization_id=org_a,
        start_date=date(2026, 12, 1),
        end_date=date(2026, 12, 29),
        user_id=user_a,
    )
    assert agent_mock.call_count == 3

    # Cache TTL expiry check on real Redis.
    exp_key, _ = ai_usage_service.build_insights_cache_key(
        organization_id=org_a,
        start_date="2026-11-01",
        end_date="2026-11-02",
        analytics_payload={"x": 1},
    )
    ai_usage_service.store_cached_insights(
        cache_key=exp_key,
        organization_id=org_a,
        insights=_sample_insights("short lived"),
        ttl_seconds=1,
    )
    assert (
        ai_usage_service.get_cached_insights(cache_key=exp_key, organization_id=org_a) is not None
    )
    time.sleep(1.2)
    assert ai_usage_service.get_cached_insights(cache_key=exp_key, organization_id=org_a) is None

    # Corrupted cache entry is evicted cleanly.
    bad_key, _ = ai_usage_service.build_insights_cache_key(
        organization_id=org_a,
        start_date="2026-10-01",
        end_date="2026-10-02",
        analytics_payload={"bad": True},
    )
    cache_client.set(bad_key, "{not-valid-json", ex=60)
    assert ai_usage_service.get_cached_insights(cache_key=bad_key, organization_id=org_a) is None
    assert cache_client.get(bad_key) is None

    # Concurrent daily quota enforcement on real Redis Lua script.
    monkeypatch.setattr(settings, "AI_ORG_PER_MINUTE_LIMIT", 100)
    monkeypatch.setattr(settings, "AI_USER_PER_MINUTE_LIMIT", 100)
    monkeypatch.setattr(settings, "AI_ORG_DAILY_LIMIT", 4)
    q_org = uuid4()
    allowed = 0
    rejected = 0
    lock = threading.Lock()

    def try_quota():
        nonlocal allowed, rejected
        try:
            ai_usage_service.enforce_ai_quota(
                organization_id=q_org,
                user_id=uuid4(),
                now=fixed_now,
            )
            with lock:
                allowed += 1
        except ai_usage_service.AIQuotaExceededError:
            with lock:
                rejected += 1

    threads = [threading.Thread(target=try_quota) for _ in range(10)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert allowed == 4
    assert rejected == 6

    # HTTP endpoint: cache hits still hit request-frequency protection (20 req/min).
    freq_org = uuid4()
    freq_user = uuid4()
    monkeypatch.setattr(settings, "AI_ORG_PER_MINUTE_LIMIT", 50)
    monkeypatch.setattr(settings, "AI_USER_PER_MINUTE_LIMIT", 50)
    monkeypatch.setattr(settings, "AI_ORG_DAILY_LIMIT", 50)
    main_app.dependency_overrides[get_db] = lambda: Mock()
    main_app.dependency_overrides[get_current_user] = lambda: Mock(id=freq_user)
    main_app.dependency_overrides[get_current_organization_membership] = lambda: Mock(
        organization_id=freq_org, role="owner"
    )
    leads_state["count"] = 5
    calls_before = agent_mock.call_count
    client = TestClient(main_app)
    try:
        for _ in range(20):
            resp = client.get(
                "/api/v1/analytics/insights?start_date=2026-12-01&end_date=2026-12-29",
                headers={"X-Organization-ID": str(freq_org)},
            )
            assert resp.status_code == 200
        # Only 1 actual Gemini generation occurred; remaining 19 were cache hits.
        assert agent_mock.call_count == calls_before + 1
        # 21st request hits per-user request-frequency limit even though it would be a cache hit.
        blocked = client.get(
            "/api/v1/analytics/insights?start_date=2026-12-01&end_date=2026-12-29",
            headers={"X-Organization-ID": str(freq_org)},
        )
        assert blocked.status_code == 429
        assert int(blocked.headers["Retry-After"]) >= 1
    finally:
        main_app.dependency_overrides.clear()

    # Confirm usage counters recorded cleanly without storing prompts/payloads.
    usage = ai_usage_service.get_organization_ai_usage(freq_org)
    assert usage.generations == 1
    assert usage.cache_hits == 19
    assert rl_client.exists(f"ai:usage:v1:{freq_org}:{usage.date}") == 1
