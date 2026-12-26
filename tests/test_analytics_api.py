from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.api.v1.auth as auth_api
import app.models
import app.services.auth_service as auth_service
from app.core.database import Base, get_db
from app.main import app
from app.models.organization_membership import OrganizationMembership
from app.models.user import User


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
