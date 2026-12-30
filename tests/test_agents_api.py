from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.jwt import create_access_token
from app.core.llm import AIProviderRateLimitError, AIProviderTimeoutError
from app.core.redis_clients import set_ai_cache_redis_override, set_rate_limit_redis_override
from app.main import app
from app.models.client import Client
from app.models.expense import Expense
from app.models.invoice import Invoice
from app.models.lead import Lead
from app.models.organization import Organization
from app.models.organization_membership import OrganizationMembership
from app.models.project import Project
from app.models.task import Task
from app.models.user import User
from app.schemas.agent import AgentAnalysisResponse
from app.schemas.ai import LeadClassificationResponse
from app.services import ai_agent_service, ai_usage_service


@pytest.fixture
def test_db():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(dbapi_connection, connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    session_factory = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )
    Base.metadata.create_all(bind=engine)
    yield session_factory
    Base.metadata.drop_all(bind=engine)
    engine.dispose()


@pytest.fixture
def env(test_db):
    db = test_db()
    org_a = Organization(name="Org Alpha", email="alpha@example.com")
    org_b = Organization(name="Org Beta", email="beta@example.com")
    owner_a = User(email="owner-a@example.com", is_active=True, is_email_verified=True)
    staff_a = User(email="staff-a@example.com", is_active=True, is_email_verified=True)
    owner_b = User(email="owner-b@example.com", is_active=True, is_email_verified=True)
    db.add_all([org_a, org_b, owner_a, staff_a, owner_b])
    db.flush()

    db.add_all(
        [
            OrganizationMembership(
                organization_id=org_a.id, user_id=owner_a.id, role="owner", is_active=True
            ),
            OrganizationMembership(
                organization_id=org_a.id, user_id=staff_a.id, role="staff", is_active=True
            ),
            OrganizationMembership(
                organization_id=org_b.id, user_id=owner_b.id, role="owner", is_active=True
            ),
        ]
    )

    lead_a = Lead(
        organization_id=org_a.id,
        name="Secret Person Name",
        email="secret-lead@example.com",
        phone="9999999999",
        company="Acme Retail",
        source="website",
        status="new",
        notes=(
            "Call Jane Note at jane.note@example.com or +1-555-0199 "
            "about urgent order of 50 units needed this week."
        ),
        created_by=owner_a.id,
    )
    lead_b = Lead(
        organization_id=org_b.id,
        name="Beta Secret",
        email="beta-lead@example.com",
        notes="Beta organization confidential enquiry text.",
        created_by=owner_b.id,
    )
    client_a = Client(
        organization_id=org_a.id,
        name="Client Secret Name",
        email="secret-client@example.com",
        created_by=owner_a.id,
    )
    db.add_all([lead_a, lead_b, client_a])
    db.flush()

    proj_a = Project(
        organization_id=org_a.id,
        name="Store Rollout",
        status="active",
        priority="high",
        due_date=datetime.now(UTC).date() - timedelta(days=2),
        created_by=owner_a.id,
    )
    proj_b = Project(
        organization_id=org_b.id,
        name="Beta Confidential Project",
        status="active",
        priority="urgent",
        created_by=owner_b.id,
    )
    db.add_all([proj_a, proj_b])
    db.flush()

    task_a = Task(
        organization_id=org_a.id,
        project_id=proj_a.id,
        title="Install POS",
        status="todo",
        priority="high",
        due_date=datetime.now(UTC).date() - timedelta(days=1),
        assigned_to=staff_a.id,
        created_by=owner_a.id,
    )
    inv_a = Invoice(
        organization_id=org_a.id,
        client_id=client_a.id,
        invoice_number="INV-001",
        issue_date=date(2026, 12, 1),
        due_date=date(2026, 12, 15),
        subtotal=Decimal("1000.00"),
        tax_amount=Decimal("0.00"),
        total_amount=Decimal("1000.00"),
        amount_paid=Decimal("200.00"),
        currency="INR",
        status="partially_paid",
        notes="confidential-invoice-note",
        created_by=owner_a.id,
    )
    exp_a = Expense(
        organization_id=org_a.id,
        title="Rent",
        category="operations",
        amount=Decimal("300.00"),
        currency="INR",
        expense_date=date(2026, 12, 10),
        status="recorded",
        created_by=owner_a.id,
    )
    db.add_all([task_a, inv_a, exp_a])
    db.commit()

    def headers_for(user, org):
        tok = create_access_token(user.id, user.token_version)
        return {"Authorization": f"Bearer {tok}", "X-Organization-ID": str(org.id)}

    def override_get_db():
        s = test_db()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as tc:
        yield {
            "client": tc,
            "db_factory": test_db,
            "org_a": org_a,
            "org_b": org_b,
            "owner_a_headers": headers_for(owner_a, org_a),
            "staff_a_headers": headers_for(staff_a, org_a),
            "owner_b_headers": headers_for(owner_b, org_b),
            "lead_a": lead_a,
            "lead_b": lead_b,
            "proj_a": proj_a,
            "proj_b": proj_b,
        }
    app.dependency_overrides.clear()


def _analysis() -> AgentAnalysisResponse:
    return AgentAnalysisResponse(
        summary="Advisory summary with clear operational insight.",
        findings=["Overdue items detected."],
        recommendations=["Prioritize overdue work."],
        confidence=0.88,
    )


def _classification() -> LeadClassificationResponse:
    return LeadClassificationResponse(
        priority="hot",
        reasoning="Urgent bulk order requirement.",
        confidence=0.92,
    )


def test_unauthenticated_and_role_enforcement(env, monkeypatch):
    client = env["client"]
    # Unauthenticated rejected on all 4 endpoints.
    for path, payload in [
        ("/api/v1/agents/lead", {"enquiry": "We need 50 laptops urgently today."}),
        ("/api/v1/agents/project", {}),
        (
            "/api/v1/agents/finance",
            {"start_date": "2026-12-01", "end_date": "2026-12-29"},
        ),
        ("/api/v1/agents/operations", {}),
    ]:
        assert client.post(path, json=payload).status_code == 401

    # Staff blocked from lead, finance, and operations; allowed on project.
    monkeypatch.setattr(ai_agent_service, "run_project_agent", lambda _ctx: _analysis())
    assert (
        client.post(
            "/api/v1/agents/lead",
            json={"enquiry": "We need 50 laptops urgently today."},
            headers=env["staff_a_headers"],
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/v1/agents/finance",
            json={"start_date": "2026-12-01", "end_date": "2026-12-29"},
            headers=env["staff_a_headers"],
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/v1/agents/operations",
            json={},
            headers=env["staff_a_headers"],
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/v1/agents/project",
            json={},
            headers=env["staff_a_headers"],
        ).status_code
        == 200
    )


def test_strict_validation_rejects_org_override_and_invalid_inputs(env):
    client = env["client"]
    h = env["owner_a_headers"]

    # Rejects organization_id in request body (extra="forbid").
    assert (
        client.post(
            "/api/v1/agents/project",
            json={"organization_id": str(env["org_b"].id)},
            headers=h,
        ).status_code
        == 422
    )
    # Rejects both or neither lead_id/enquiry.
    assert client.post("/api/v1/agents/lead", json={}, headers=h).status_code == 422
    assert (
        client.post(
            "/api/v1/agents/lead",
            json={"lead_id": str(env["lead_a"].id), "enquiry": "Too many fields provided here."},
            headers=h,
        ).status_code
        == 422
    )
    # Rejects oversized enquiry and invalid date ranges.
    assert (
        client.post(
            "/api/v1/agents/lead",
            json={"enquiry": "x" * 5001},
            headers=h,
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/v1/agents/finance",
            json={"start_date": "2026-12-31", "end_date": "2026-12-01"},
            headers=h,
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/v1/agents/finance",
            json={"start_date": "2026-01-01", "end_date": "2027-01-02"},
            headers=h,
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/v1/agents/project",
            json={"start_date": "9999-12-01", "end_date": "9999-12-31"},
            headers=h,
        ).status_code
        == 422
    )


def test_cross_org_resource_ids_return_404_and_context_excludes_pii(env, monkeypatch):
    client = env["client"]
    h = env["owner_a_headers"]
    captured: dict[str, str] = {}

    def fake_lead(text: str):
        captured["lead"] = text
        return _classification()

    def fake_project(text: str):
        captured["project"] = text
        return _analysis()

    def fake_finance(text: str):
        captured["finance"] = text
        return _analysis()

    def fake_ops(text: str):
        captured["ops"] = text
        return _analysis()

    monkeypatch.setattr(ai_agent_service, "run_lead_agent", fake_lead)
    monkeypatch.setattr(ai_agent_service, "run_project_agent", fake_project)
    monkeypatch.setattr(ai_agent_service, "run_finance_agent", fake_finance)
    monkeypatch.setattr(ai_agent_service, "run_operations_agent", fake_ops)

    # Cross-org lead_id and project_id rejected cleanly with 404 (no leak).
    assert (
        client.post(
            "/api/v1/agents/lead",
            json={"lead_id": str(env["lead_b"].id)},
            headers=h,
        ).status_code
        == 404
    )
    assert (
        client.post(
            "/api/v1/agents/project",
            json={"project_id": str(env["proj_b"].id)},
            headers=h,
        ).status_code
        == 404
    )

    # Valid org-owned calls succeed and strip direct PII, free-text notes, and cross-org data.
    r_lead = client.post("/api/v1/agents/lead", json={"lead_id": str(env["lead_a"].id)}, headers=h)
    assert r_lead.status_code == 200
    assert r_lead.json()["classification"]["priority"] == "hot"
    for excluded in (
        "Secret Person Name",
        "secret-lead@example.com",
        "9999999999",
        "Jane Note",
        "jane.note@example.com",
        "+1-555-0199",
        "50 units",
        "Beta",
    ):
        assert excluded not in captured["lead"]
    assert "Lead status: new" in captured["lead"]
    assert "Source: website" in captured["lead"]
    assert "Company: Acme Retail" in captured["lead"]

    # Lead with notes only (no source/company) returns 422 without invoking Gemini.
    db = env["db_factory"]()
    try:
        sparse_lead = Lead(
            organization_id=env["org_a"].id,
            name="Sparse Person",
            email="sparse@example.com",
            notes="Private note with john@example.com and +1-555-0100.",
            created_by=db.query(User).filter_by(email="owner-a@example.com").one().id,
        )
        db.add(sparse_lead)
        db.commit()
        sparse_lead_id = sparse_lead.id
    finally:
        db.close()

    fail_if_called = Mock(side_effect=AssertionError("lead agent must not run"))
    monkeypatch.setattr(ai_agent_service, "run_lead_agent", fail_if_called)
    assert (
        client.post(
            "/api/v1/agents/lead",
            json={"lead_id": str(sparse_lead_id)},
            headers=h,
        ).status_code
        == 422
    )
    fail_if_called.assert_not_called()
    monkeypatch.setattr(ai_agent_service, "run_lead_agent", fake_lead)

    r_proj = client.post(
        "/api/v1/agents/project", json={"project_id": str(env["proj_a"].id)}, headers=h
    )
    assert r_proj.status_code == 200
    assert "Beta Confidential" not in captured["project"]

    r_fin = client.post(
        "/api/v1/agents/finance",
        json={"start_date": "2026-12-01", "end_date": "2026-12-31"},
        headers=h,
    )
    assert r_fin.status_code == 200
    for forbidden in ("Client Secret Name", "secret-client@example.com", "confidential-invoice"):
        assert forbidden not in captured["finance"]
    assert "INR" in captured["finance"]

    r_ops = client.post("/api/v1/agents/operations", json={}, headers=h)
    assert r_ops.status_code == 200
    assert "staff-a@example.com" not in captured["ops"]
    assert "anonymized_open_tasks_per_assignee" in captured["ops"]

    # Confirm zero cache writes occurred for PII / sensitive agents.
    cache_stub = Mock()
    set_ai_cache_redis_override(cache_stub)
    try:
        client.post("/api/v1/agents/lead", json={"lead_id": str(env["lead_a"].id)}, headers=h)
        client.post(
            "/api/v1/agents/finance",
            json={"start_date": "2026-12-01", "end_date": "2026-12-31"},
            headers=h,
        )
    finally:
        set_ai_cache_redis_override(None)
    cache_stub.set.assert_not_called()


def test_empty_org_datasets_handled_gracefully(env, monkeypatch):
    monkeypatch.setattr(ai_agent_service, "run_project_agent", lambda _ctx: _analysis())
    monkeypatch.setattr(ai_agent_service, "run_finance_agent", lambda _ctx: _analysis())
    monkeypatch.setattr(ai_agent_service, "run_operations_agent", lambda _ctx: _analysis())

    client = env["client"]
    h = env["owner_b_headers"]
    assert client.post("/api/v1/agents/project", json={}, headers=h).status_code == 200
    assert (
        client.post(
            "/api/v1/agents/finance",
            json={"start_date": "2026-12-01", "end_date": "2026-12-31"},
            headers=h,
        ).status_code
        == 200
    )
    assert client.post("/api/v1/agents/operations", json={}, headers=h).status_code == 200


def test_provider_errors_invalid_output_quota_and_redis_503(env, monkeypatch):
    client = env["client"]
    h = env["owner_a_headers"]

    # Provider timeout -> 504; provider rate limit -> 429; invalid output -> 502.
    monkeypatch.setattr(
        ai_agent_service, "run_project_agent", Mock(side_effect=AIProviderTimeoutError())
    )
    assert client.post("/api/v1/agents/project", json={}, headers=h).status_code == 504

    monkeypatch.setattr(
        ai_agent_service, "run_finance_agent", Mock(side_effect=AIProviderRateLimitError())
    )
    assert (
        client.post(
            "/api/v1/agents/finance",
            json={"start_date": "2026-12-01", "end_date": "2026-12-31"},
            headers=h,
        ).status_code
        == 429
    )

    monkeypatch.setattr(
        ai_agent_service, "run_operations_agent", Mock(return_value={"bad": "output"})
    )
    assert client.post("/api/v1/agents/operations", json={}, headers=h).status_code == 502

    # Daily quota exceeded -> 429 with Retry-After.
    monkeypatch.setattr(
        ai_agent_service,
        "enforce_ai_quota",
        Mock(
            side_effect=ai_usage_service.AIQuotaExceededError(
                scope="org_daily", retry_after_seconds=120
            )
        ),
    )
    q_resp = client.post("/api/v1/agents/project", json={}, headers=h)
    assert q_resp.status_code == 429
    assert q_resp.headers["Retry-After"] == "120"

    # Redis unavailable with RATE_LIMIT_ENABLED=true -> fail-closed 503.
    failing = Mock()
    failing.eval.side_effect = OSError("redis down")
    set_rate_limit_redis_override(failing)
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", True)
    try:
        assert client.post("/api/v1/agents/project", json={}, headers=h).status_code == 503
    finally:
        set_rate_limit_redis_override(None)
