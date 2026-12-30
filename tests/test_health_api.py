from datetime import UTC, datetime, timedelta
from threading import Thread
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient

from app.core import scheduler as scheduler_module
from app.core.database import get_db
from app.main import app


@pytest.fixture
def health_client():
    ok_db = Mock()
    ok_db.execute.return_value = Mock()

    def override_get_db():
        yield ok_db

    scheduler_module.runner_heartbeat.reset()
    app.dependency_overrides[get_db] = override_get_db
    client = TestClient(app)
    try:
        yield client, ok_db
    finally:
        scheduler_module.runner_heartbeat.reset()
        app.dependency_overrides.clear()


def test_liveness_health_endpoint_unchanged(health_client):
    client, _ = health_client
    resp = client.get("/api/v1/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "healthy"
    assert "application" in data
    assert "environment" in data


def test_readiness_starting_during_grace_period(health_client, monkeypatch):
    client, _ = health_client
    t0 = datetime.now(UTC)
    monkeypatch.setattr(scheduler_module, "scheduler", SimpleNamespace(running=True))
    scheduler_module.runner_heartbeat.mark_started(now=t0)

    resp = client.get("/api/v1/health/ready")
    assert resp.status_code == 200
    assert resp.json()["status"] == "ready"
    assert resp.json()["checks"] == {
        "database": "available",
        "scheduler": "running",
        "automation_runner": "starting",
    }


def test_readiness_ready_when_db_available_and_runner_healthy(health_client, monkeypatch):
    client, ok_db = health_client
    t0 = datetime.now(UTC)
    monkeypatch.setattr(scheduler_module, "scheduler", SimpleNamespace(running=True))
    scheduler_module.runner_heartbeat.mark_started(now=t0 - timedelta(seconds=20))
    scheduler_module.runner_heartbeat.record_tick_succeeded(worker_id="runner-1", now=t0)

    resp = client.get("/api/v1/health/ready")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ready"
    assert data["checks"] == {
        "database": "available",
        "scheduler": "running",
        "automation_runner": "healthy",
    }
    assert "runner-1" not in resp.text
    ok_db.execute.assert_called_once()
    ok_db.commit.assert_not_called()
    ok_db.add.assert_not_called()


def test_readiness_503_when_scheduler_stopped(health_client, monkeypatch):
    client, _ = health_client
    monkeypatch.setattr(scheduler_module, "scheduler", SimpleNamespace(running=False))

    resp = client.get("/api/v1/health/ready")
    assert resp.status_code == 503
    data = resp.json()
    assert data["status"] == "degraded"
    assert data["checks"] == {
        "database": "available",
        "scheduler": "stopped",
        "automation_runner": "stopped",
    }


def test_readiness_503_when_runner_stale_or_degraded(health_client, monkeypatch):
    client, _ = health_client
    t0 = datetime.now(UTC)
    monkeypatch.setattr(scheduler_module, "scheduler", SimpleNamespace(running=True))

    # Stale: last success older than 90s threshold.
    scheduler_module.runner_heartbeat.mark_started(now=t0 - timedelta(seconds=200))
    scheduler_module.runner_heartbeat.record_tick_succeeded(now=t0 - timedelta(seconds=120))
    stale_resp = client.get("/api/v1/health/ready")
    assert stale_resp.status_code == 503
    assert stale_resp.json()["checks"]["automation_runner"] == "stale"

    # Degraded: 3 consecutive failures.
    scheduler_module.runner_heartbeat.record_tick_failed(now=t0 - timedelta(seconds=3))
    scheduler_module.runner_heartbeat.record_tick_failed(now=t0 - timedelta(seconds=2))
    scheduler_module.runner_heartbeat.record_tick_failed(now=t0 - timedelta(seconds=1))
    degraded_resp = client.get("/api/v1/health/ready")
    assert degraded_resp.status_code == 503
    assert degraded_resp.json()["checks"]["automation_runner"] == "degraded"

    # Recovery: a later successful tick restores healthy state.
    scheduler_module.runner_heartbeat.record_tick_succeeded(now=t0)
    recovered_resp = client.get("/api/v1/health/ready")
    assert recovered_resp.status_code == 200
    assert recovered_resp.json()["checks"]["automation_runner"] == "healthy"


def test_readiness_returns_503_without_leaking_db_exception_details(monkeypatch):
    secret_error = "postgresql://admin:supersecret@internal-db:5432/prod"
    failing_db = Mock()
    failing_db.execute.side_effect = RuntimeError(secret_error)

    def override_failing_db():
        yield failing_db

    t0 = datetime.now(UTC)
    scheduler_module.runner_heartbeat.mark_started(now=t0)
    scheduler_module.runner_heartbeat.record_tick_succeeded(now=t0)
    app.dependency_overrides[get_db] = override_failing_db
    monkeypatch.setattr(scheduler_module, "scheduler", SimpleNamespace(running=True))
    client = TestClient(app)
    try:
        resp = client.get("/api/v1/health/ready")
    finally:
        scheduler_module.runner_heartbeat.reset()
        app.dependency_overrides.clear()

    assert resp.status_code == 503
    data = resp.json()
    assert data["status"] == "not_ready"
    assert data["checks"] == {
        "database": "unavailable",
        "scheduler": "running",
        "automation_runner": "healthy",
    }
    body = resp.text
    for secret in (secret_error, "supersecret", "internal-db", "postgresql://"):
        assert secret not in body


def test_runner_heartbeat_state_transitions_and_long_running_tick():
    base = datetime(2026, 12, 29, 12, 0, 0, tzinfo=UTC)
    hb = scheduler_module.RunnerHeartbeat()

    assert hb.evaluate_readiness(scheduler_running=True, now=base) == "stopped"

    # Startup grace -> starting, then stale if no tick completes within 30s.
    hb.mark_started(now=base)
    assert hb.evaluate_readiness(scheduler_running=True, now=base + timedelta(seconds=29)) == (
        "starting"
    )
    assert hb.evaluate_readiness(scheduler_running=True, now=base + timedelta(seconds=31)) == (
        "stale"
    )

    # First success -> healthy.
    hb.record_tick_succeeded(worker_id="w1", now=base + timedelta(seconds=35))
    assert hb.evaluate_readiness(scheduler_running=True, now=base + timedelta(seconds=60)) == (
        "healthy"
    )

    # Long-running tick with progress stays healthy past 90s since last success.
    hb.record_tick_started(now=base + timedelta(seconds=80))
    hb.record_tick_progress(now=base + timedelta(seconds=110))
    assert hb.evaluate_readiness(scheduler_running=True, now=base + timedelta(seconds=160)) == (
        "healthy"
    )
    # Becomes stale if progress itself stops >90s.
    assert hb.evaluate_readiness(scheduler_running=True, now=base + timedelta(seconds=201)) == (
        "stale"
    )

    # 2 failures are not yet degraded; 3rd failure marks degraded; success recovers.
    hb.record_tick_succeeded(now=base + timedelta(seconds=210))
    hb.record_tick_failed(now=base + timedelta(seconds=215))
    hb.record_tick_failed(now=base + timedelta(seconds=220))
    assert hb.evaluate_readiness(scheduler_running=True, now=base + timedelta(seconds=221)) == (
        "healthy"
    )
    hb.record_tick_failed(now=base + timedelta(seconds=225))
    assert hb.evaluate_readiness(scheduler_running=True, now=base + timedelta(seconds=226)) == (
        "degraded"
    )
    hb.record_tick_succeeded(now=base + timedelta(seconds=230))
    assert hb.evaluate_readiness(scheduler_running=True, now=base + timedelta(seconds=231)) == (
        "healthy"
    )

    hb.mark_stopped()
    assert hb.evaluate_readiness(scheduler_running=True, now=base + timedelta(seconds=232)) == (
        "stopped"
    )


def test_runner_heartbeat_thread_safety():
    hb = scheduler_module.RunnerHeartbeat()
    hb.mark_started()

    def worker(idx: int) -> None:
        for _ in range(50):
            hb.record_tick_started()
            hb.record_tick_progress()
            if idx % 2 == 0:
                hb.record_tick_succeeded(worker_id=f"w-{idx}")
            else:
                hb.record_tick_failed()
            hb.evaluate_readiness(scheduler_running=True)

    threads = [Thread(target=worker, args=(i,)) for i in range(6)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    snap = hb.snapshot()
    assert snap.tick_in_progress is False
    assert snap.last_tick_completed_at is not None
