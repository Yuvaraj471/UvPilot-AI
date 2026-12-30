from datetime import date
from decimal import Decimal
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.api.v1.auth as auth_api
import app.models
import app.services.auth_service as auth_service
import app.services.business_insights_service as business_insights_service
from app.core import llm as llm_module
from app.core.database import Base, get_db
from app.main import app
from app.models.organization_membership import OrganizationMembership
from app.models.user import User
from app.schemas.agent import AgentAnalysisResponse
from app.schemas.analytics import (
    BusinessAnalyticsResponse,
    BusinessInsightsResponse,
    FinancialMetric,
    LeadAnalyticsResponse,
    ProjectAnalyticsResponse,
    TaskAnalyticsResponse,
)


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

    testing_session_local = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )

    Base.metadata.create_all(bind=engine)

    yield testing_session_local

    Base.metadata.drop_all(bind=engine)
    engine.dispose()


@pytest.fixture
def client(test_db):
    def override_get_db():
        db = test_db()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db

    with TestClient(app) as test_client:
        yield test_client

    app.dependency_overrides.clear()


def create_authenticated_user(client, monkeypatch, email):
    captured = {}
    original_generator = auth_service.generate_verification_token

    def capture_token(db, user):
        token = original_generator(db, user)
        captured["token"] = token
        return token

    monkeypatch.setattr(
        auth_service,
        "generate_verification_token",
        capture_token,
    )

    monkeypatch.setattr(
        auth_api,
        "send_verification_email",
        lambda to_email, token: None,
    )

    registration = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": "StrongPass123!",
        },
    )

    assert registration.status_code == 201, registration.text

    verification = client.post(
        "/api/v1/auth/verify-email",
        json={"token": captured["token"]},
    )

    assert verification.status_code == 200, verification.text

    login = client.post(
        "/api/v1/auth/login",
        json={
            "email": email,
            "password": "StrongPass123!",
        },
    )

    assert login.status_code == 200, login.text

    return {
        "Authorization": f"Bearer {login.json()['access_token']}",
    }


def create_organization(client, auth_headers):
    response = client.post(
        "/api/v1/organizations",
        json={
            "name": "Analytics Test Agency",
            "email": "analytics-agency@example.com",
        },
        headers=auth_headers,
    )

    assert response.status_code == 201, response.text

    return response.json()


def organization_headers(auth_headers, organization_id):
    return {
        **auth_headers,
        "X-Organization-ID": str(organization_id),
    }


def test_get_business_analytics_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "analytics_owner@example.com",
    )

    organization = create_organization(client, auth_headers)

    headers = organization_headers(
        auth_headers,
        organization["id"],
    )

    response = client.get(
        "/api/v1/analytics",
        params={
            "start_date": "2026-12-01",
            "end_date": "2026-12-31",
        },
        headers=headers,
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["organization_id"] == organization["id"]
    assert data["start_date"] == "2026-12-01"
    assert data["end_date"] == "2026-12-31"
    assert data["financial"] == []
    assert data["leads"]["total_leads"] == 0
    assert data["leads"]["converted_leads"] == 0
    assert data["projects"]["total_projects"] == 0
    assert data["tasks"]["total_tasks"] == 0


def test_get_business_analytics_requires_authentication(client):
    response = client.get(
        "/api/v1/analytics",
        params={
            "start_date": "2026-12-01",
            "end_date": "2026-12-31",
        },
    )

    assert response.status_code == 401


def test_get_business_analytics_invalid_date_range(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "analytics_dates@example.com",
    )

    organization = create_organization(client, auth_headers)

    headers = organization_headers(
        auth_headers,
        organization["id"],
    )

    response = client.get(
        "/api/v1/analytics",
        params={
            "start_date": "2026-12-31",
            "end_date": "2026-12-01",
        },
        headers=headers,
    )

    assert response.status_code == 422


def test_get_business_analytics_rejects_non_member(
    client,
    monkeypatch,
):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "analytics_isolation_owner@example.com",
    )

    organization = create_organization(client, owner_headers)

    other_headers = create_authenticated_user(
        client,
        monkeypatch,
        "analytics_isolation_other@example.com",
    )

    response = client.get(
        "/api/v1/analytics",
        params={
            "start_date": "2026-12-01",
            "end_date": "2026-12-31",
        },
        headers=organization_headers(
            other_headers,
            organization["id"],
        ),
    )

    assert response.status_code == 403


def test_staff_can_access_business_analytics(
    client,
    monkeypatch,
    test_db,
):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "analytics_staff_owner@example.com",
    )

    organization = create_organization(client, owner_headers)

    staff_headers = create_authenticated_user(
        client,
        monkeypatch,
        "analytics_staff_member@example.com",
    )

    db = test_db()

    try:
        member = db.scalar(select(User).where(User.email == "analytics_staff_member@example.com"))

        assert member is not None
        member_id = member.id
    finally:
        db.close()

    db = test_db()

    try:
        membership = OrganizationMembership(
            organization_id=UUID(organization["id"]),
            user_id=member_id,
            role="staff",
            is_active=True,
        )

        db.add(membership)
        db.commit()
    finally:
        db.close()

    response = client.get(
        "/api/v1/analytics",
        params={
            "start_date": "2026-12-01",
            "end_date": "2026-12-31",
        },
        headers=organization_headers(
            staff_headers,
            organization["id"],
        ),
    )

    assert response.status_code == 200, response.text
    assert response.json()["organization_id"] == organization["id"]


def test_get_business_insights_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "business_insights_owner@example.com",
    )

    organization = create_organization(client, auth_headers)

    headers = organization_headers(
        auth_headers,
        organization["id"],
    )

    analytics = BusinessAnalyticsResponse(
        organization_id=UUID(organization["id"]),
        start_date=date(2026, 12, 1),
        end_date=date(2026, 12, 31),
        financial=[
            FinancialMetric(
                currency="INR",
                collected_revenue=Decimal("100000"),
                invoiced_revenue=Decimal("120000"),
                outstanding_balance=Decimal("20000"),
                total_expenses=Decimal("40000"),
                net_cash_flow=Decimal("60000"),
            )
        ],
        leads=LeadAnalyticsResponse(
            total_leads=100,
            converted_leads=25,
            conversion_rate=25.0,
        ),
        projects=ProjectAnalyticsResponse(
            total_projects=20,
            active_projects=8,
            completed_projects=10,
            overdue_projects=2,
        ),
        tasks=TaskAnalyticsResponse(
            total_tasks=200,
            completed_tasks=150,
            pending_tasks=40,
            overdue_tasks=10,
        ),
    )

    insights = AgentAnalysisResponse(
        summary="Business performance is positive.",
        findings=["Revenue exceeds expenses."],
        recommendations=["Follow up on outstanding invoices."],
        confidence=0.95,
    )

    def mock_generate_business_insights(
        db,
        organization_id,
        start_date,
        end_date,
        user_id=None,
    ):
        assert organization_id == UUID(organization["id"])
        assert start_date == date(2026, 12, 1)
        assert end_date == date(2026, 12, 31)

        return BusinessInsightsResponse(
            analytics=analytics,
            insights=insights,
        )

    monkeypatch.setattr(
        business_insights_service,
        "generate_business_insights",
        mock_generate_business_insights,
    )

    response = client.get(
        "/api/v1/analytics/insights",
        params={
            "start_date": "2026-12-01",
            "end_date": "2026-12-31",
        },
        headers=headers,
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["analytics"]["organization_id"] == organization["id"]
    assert data["analytics"]["financial"][0]["currency"] == "INR"
    assert data["analytics"]["leads"]["total_leads"] == 100
    assert data["insights"]["summary"] == insights.summary
    assert data["insights"]["confidence"] == 0.95


def test_get_business_insights_requires_authentication(client):
    response = client.get(
        "/api/v1/analytics/insights",
        params={
            "start_date": "2026-12-01",
            "end_date": "2026-12-31",
        },
    )

    assert response.status_code == 401


def test_get_business_insights_invalid_date_range(
    client,
    monkeypatch,
):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "business_insights_dates@example.com",
    )

    organization = create_organization(client, auth_headers)

    response = client.get(
        "/api/v1/analytics/insights",
        params={
            "start_date": "2026-12-31",
            "end_date": "2026-12-01",
        },
        headers=organization_headers(
            auth_headers,
            organization["id"],
        ),
    )

    assert response.status_code == 422


@pytest.mark.parametrize(
    ("endpoint", "start_date", "end_date", "expected_status"),
    [
        ("/api/v1/analytics", "2024-01-01", "2024-12-31", 200),
        ("/api/v1/analytics", "2026-01-01", "2027-01-02", 422),
        ("/api/v1/analytics/insights", "2026-01-01", "2027-01-02", 422),
        ("/api/v1/analytics", None, "2026-12-31", 422),
        ("/api/v1/analytics/insights", "2026-12-01", None, 422),
    ],
)
def test_analytics_date_range_bounds_and_missing_params(
    client,
    monkeypatch,
    endpoint,
    start_date,
    end_date,
    expected_status,
):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        f"bounds_{abs(hash((endpoint, start_date, end_date)))}@example.com",
    )
    organization = create_organization(client, auth_headers)
    params = {}
    if start_date is not None:
        params["start_date"] = start_date
    if end_date is not None:
        params["end_date"] = end_date

    response = client.get(
        endpoint,
        params=params,
        headers=organization_headers(auth_headers, organization["id"]),
    )
    assert response.status_code == expected_status, response.text


@pytest.mark.parametrize(
    ("error_cls", "expected_status"),
    [
        ("AIProviderRateLimitError", 429),
        ("AIProviderTimeoutError", 504),
        ("AIProviderUnavailableError", 503),
        ("AIProviderUpstreamError", 502),
    ],
)
def test_get_business_insights_maps_provider_errors(
    client,
    monkeypatch,
    error_cls,
    expected_status,
):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        f"insights_err_{expected_status}@example.com",
    )
    organization = create_organization(client, auth_headers)
    error_type = getattr(llm_module, error_cls)

    def raise_provider_error(db, organization_id, start_date, end_date, user_id=None):
        raise error_type()

    monkeypatch.setattr(
        business_insights_service,
        "generate_business_insights",
        raise_provider_error,
    )

    response = client.get(
        "/api/v1/analytics/insights",
        params={"start_date": "2026-12-01", "end_date": "2026-12-31"},
        headers=organization_headers(auth_headers, organization["id"]),
    )

    assert response.status_code == expected_status, response.text
    detail = response.json()["detail"]
    assert "api_key" not in detail.lower()
    assert "traceback" not in detail.lower()


def test_get_business_insights_accepts_exactly_366_days(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "insights_366_owner@example.com",
    )
    organization = create_organization(client, auth_headers)
    org_id = UUID(organization["id"])

    def mock_generate(db, organization_id, start_date, end_date, user_id=None):
        assert organization_id == org_id
        assert (end_date - start_date).days + 1 == 366
        return BusinessInsightsResponse(
            analytics=BusinessAnalyticsResponse(
                organization_id=org_id,
                start_date=start_date,
                end_date=end_date,
                financial=[],
                leads=LeadAnalyticsResponse(total_leads=0, converted_leads=0, conversion_rate=0.0),
                projects=ProjectAnalyticsResponse(
                    total_projects=0, active_projects=0, completed_projects=0, overdue_projects=0
                ),
                tasks=TaskAnalyticsResponse(
                    total_tasks=0, completed_tasks=0, pending_tasks=0, overdue_tasks=0
                ),
            ),
            insights=AgentAnalysisResponse(
                summary="Full leap year summary.",
                findings=["All clear."],
                recommendations=["Continue tracking."],
                confidence=0.8,
            ),
        )

    monkeypatch.setattr(
        business_insights_service,
        "generate_business_insights",
        mock_generate,
    )

    response = client.get(
        "/api/v1/analytics/insights",
        params={"start_date": "2024-01-01", "end_date": "2024-12-31"},
        headers=organization_headers(auth_headers, organization["id"]),
    )
    assert response.status_code == 200, response.text
