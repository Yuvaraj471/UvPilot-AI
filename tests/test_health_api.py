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

    app.dependency_overrides[get_db] = override_get_db
    client = TestClient(app)
    try:
        yield client, ok_db
    finally:
        app.dependency_overrides.clear()


def test_liveness_health_endpoint_unchanged(health_client):
    client, _ = health_client
    resp = client.get("/api/v1/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "healthy"
    assert "application" in data
    assert "environment" in data


def test_readiness_ready_when_db_available_and_scheduler_running(health_client, monkeypatch):
    client, ok_db = health_client
    monkeypatch.setattr(scheduler_module, "scheduler", SimpleNamespace(running=True))

    resp = client.get("/api/v1/health/ready")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ready"
    assert data["checks"] == {
        "database": "available",
        "scheduler": "running",
        "automation_runner": "unknown",
    }
    ok_db.execute.assert_called_once()
    ok_db.commit.assert_not_called()
    ok_db.add.assert_not_called()


def test_readiness_degraded_when_scheduler_stopped(health_client, monkeypatch):
    client, _ = health_client
    monkeypatch.setattr(scheduler_module, "scheduler", SimpleNamespace(running=False))

    resp = client.get("/api/v1/health/ready")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "degraded"
    assert data["checks"] == {
        "database": "available",
        "scheduler": "stopped",
        "automation_runner": "unknown",
    }


def test_readiness_returns_503_without_leaking_db_exception_details(monkeypatch):
    secret_error = "postgresql://admin:supersecret@internal-db:5432/prod"
    failing_db = Mock()
    failing_db.execute.side_effect = RuntimeError(secret_error)

    def override_failing_db():
        yield failing_db

    app.dependency_overrides[get_db] = override_failing_db
    monkeypatch.setattr(scheduler_module, "scheduler", SimpleNamespace(running=True))
    client = TestClient(app)
    try:
        resp = client.get("/api/v1/health/ready")
    finally:
        app.dependency_overrides.clear()

    assert resp.status_code == 503
    data = resp.json()
    assert data["status"] == "not_ready"
    assert data["checks"] == {
        "database": "unavailable",
        "scheduler": "running",
        "automation_runner": "unknown",
    }
    body = resp.text
    for secret in (secret_error, "supersecret", "internal-db", "postgresql://"):
        assert secret not in body
