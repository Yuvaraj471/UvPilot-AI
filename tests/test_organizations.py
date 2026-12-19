from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.api.v1.auth as auth_api
import app.models
import app.services.auth_service as auth_service
from app.core.database import Base, get_db
from app.main import app
from app.models.organization_membership import OrganizationMembership


@pytest.fixture
def test_db():
    """Create an isolated SQLite database for each test."""

    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    TestingSessionLocal = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )

    Base.metadata.create_all(bind=engine)

    yield TestingSessionLocal

    Base.metadata.drop_all(bind=engine)
    engine.dispose()


@pytest.fixture
def client(test_db):
    """Create a test client with an isolated database."""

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
    """Register, verify, and log in a test user."""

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
    assert captured.get("token")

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

    access_token = login.json()["access_token"]

    return {
        "Authorization": f"Bearer {access_token}",
    }


def organization_headers(auth_headers, organization_id):
    """Build request headers for an organization."""

    return {
        **auth_headers,
        "X-Organization-ID": str(organization_id),
    }


def create_organization(
    client,
    auth_headers,
    name,
    email,
    **extra_fields,
):
    """Create an organization through the API."""

    payload = {
        "name": name,
        "email": email,
        **extra_fields,
    }

    return client.post(
        "/api/v1/organizations",
        json=payload,
        headers=auth_headers,
    )


def get_membership(test_db, organization_id, user_id=None):
    """Retrieve a membership using UUID-safe database comparisons."""

    organization_uuid = UUID(str(organization_id))

    statement = select(OrganizationMembership).where(
        OrganizationMembership.organization_id == organization_uuid,
    )

    if user_id is not None:
        statement = statement.where(
            OrganizationMembership.user_id == user_id,
        )

    with test_db() as db:
        return db.scalar(statement)


def test_create_organization_and_assign_owner(
    client,
    monkeypatch,
    test_db,
):
    headers = create_authenticated_user(
        client,
        monkeypatch,
        "owner@example.com",
    )

    response = create_organization(
        client,
        headers,
        "Owner Store",
        "owner-store@example.com",
    )

    assert response.status_code == 201

    data = response.json()
    organization_id = UUID(data["id"])

    membership = get_membership(test_db, organization_id)

    assert membership is not None
    assert membership.role == "owner"
    assert membership.is_active is True


def test_create_organization_requires_authentication(client):
    response = client.post(
        "/api/v1/organizations",
        json={
            "name": "Unauthorized Store",
            "email": "unauthorized@example.com",
        },
    )

    assert response.status_code in (401, 403)


def test_create_duplicate_organization_email(
    client,
    monkeypatch,
):
    headers = create_authenticated_user(
        client,
        monkeypatch,
        "duplicate-owner@example.com",
    )

    first = create_organization(
        client,
        headers,
        "First Store",
        "duplicate-store@example.com",
    )

    assert first.status_code == 201

    second = create_organization(
        client,
        headers,
        "Second Store",
        "duplicate-store@example.com",
    )

    assert second.status_code == 409


def test_list_organizations_only_returns_user_memberships(
    client,
    monkeypatch,
):
    user_a_headers = create_authenticated_user(
        client,
        monkeypatch,
        "user-a@example.com",
    )

    user_b_headers = create_authenticated_user(
        client,
        monkeypatch,
        "user-b@example.com",
    )

    first = create_organization(
        client,
        user_a_headers,
        "User A Store",
        "user-a-store@example.com",
    )

    second = create_organization(
        client,
        user_b_headers,
        "User B Store",
        "user-b-store@example.com",
    )

    assert first.status_code == 201
    assert second.status_code == 201

    response = client.get(
        "/api/v1/organizations",
        headers=user_a_headers,
    )

    assert response.status_code == 200

    data = response.json()

    assert data["total"] == 1
    assert len(data["items"]) == 1
    assert data["items"][0]["name"] == "User A Store"


def test_get_organization_as_active_member(
    client,
    monkeypatch,
):
    headers = create_authenticated_user(
        client,
        monkeypatch,
        "member@example.com",
    )

    created = create_organization(
        client,
        headers,
        "Member Store",
        "member-store@example.com",
    )

    assert created.status_code == 201

    organization_id = created.json()["id"]

    response = client.get(
        f"/api/v1/organizations/{organization_id}",
        headers=organization_headers(headers, organization_id),
    )

    assert response.status_code == 200
    assert response.json()["name"] == "Member Store"


def test_get_organization_rejects_non_member(
    client,
    monkeypatch,
):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "organization-owner@example.com",
    )

    other_user_headers = create_authenticated_user(
        client,
        monkeypatch,
        "other-user@example.com",
    )

    created = create_organization(
        client,
        owner_headers,
        "Private Store",
        "private-store@example.com",
    )

    organization_id = created.json()["id"]

    response = client.get(
        f"/api/v1/organizations/{organization_id}",
        headers=organization_headers(
            other_user_headers,
            organization_id,
        ),
    )

    assert response.status_code == 403


def test_get_organization_rejects_mismatched_path_id(
    client,
    monkeypatch,
):
    headers = create_authenticated_user(
        client,
        monkeypatch,
        "mismatch@example.com",
    )

    first = create_organization(
        client,
        headers,
        "First Store",
        "first-mismatch@example.com",
    )

    second = create_organization(
        client,
        headers,
        "Second Store",
        "second-mismatch@example.com",
    )

    first_id = first.json()["id"]
    second_id = second.json()["id"]

    response = client.get(
        f"/api/v1/organizations/{second_id}",
        headers=organization_headers(headers, first_id),
    )

    assert response.status_code == 404


def test_update_organization_as_owner(
    client,
    monkeypatch,
):
    headers = create_authenticated_user(
        client,
        monkeypatch,
        "update-owner@example.com",
    )

    created = create_organization(
        client,
        headers,
        "Original Store",
        "original-store@example.com",
    )

    organization_id = created.json()["id"]

    response = client.patch(
        f"/api/v1/organizations/{organization_id}",
        json={"name": "Updated Store"},
        headers=organization_headers(headers, organization_id),
    )

    assert response.status_code == 200
    assert response.json()["name"] == "Updated Store"


def test_update_organization_as_admin(
    client,
    monkeypatch,
    test_db,
):
    headers = create_authenticated_user(
        client,
        monkeypatch,
        "admin-owner@example.com",
    )

    created = create_organization(
        client,
        headers,
        "Admin Store",
        "admin-store@example.com",
    )

    organization_id = UUID(created.json()["id"])

    with test_db() as db:
        membership = db.scalar(
            select(OrganizationMembership).where(
                OrganizationMembership.organization_id == organization_id,
            )
        )

        assert membership is not None
        membership.role = "admin"
        db.commit()

    response = client.patch(
        f"/api/v1/organizations/{organization_id}",
        json={"name": "Admin Updated Store"},
        headers=organization_headers(headers, organization_id),
    )

    assert response.status_code == 200
    assert response.json()["name"] == "Admin Updated Store"


def test_update_organization_rejects_staff(
    client,
    monkeypatch,
    test_db,
):
    headers = create_authenticated_user(
        client,
        monkeypatch,
        "staff-owner@example.com",
    )

    created = create_organization(
        client,
        headers,
        "Staff Store",
        "staff-store@example.com",
    )

    organization_id = UUID(created.json()["id"])

    with test_db() as db:
        membership = db.scalar(
            select(OrganizationMembership).where(
                OrganizationMembership.organization_id == organization_id,
            )
        )

        assert membership is not None
        membership.role = "staff"
        db.commit()

    response = client.patch(
        f"/api/v1/organizations/{organization_id}",
        json={"name": "Unauthorized Update"},
        headers=organization_headers(headers, organization_id),
    )

    assert response.status_code == 403


def test_update_with_duplicate_email(
    client,
    monkeypatch,
):
    headers = create_authenticated_user(
        client,
        monkeypatch,
        "duplicate-update-owner@example.com",
    )

    create_organization(
        client,
        headers,
        "First Update Store",
        "first-update@example.com",
    )

    second = create_organization(
        client,
        headers,
        "Second Update Store",
        "second-update@example.com",
    )

    second_id = second.json()["id"]

    response = client.patch(
        f"/api/v1/organizations/{second_id}",
        json={"email": "first-update@example.com"},
        headers=organization_headers(headers, second_id),
    )

    assert response.status_code == 409


def test_update_with_empty_payload(
    client,
    monkeypatch,
):
    headers = create_authenticated_user(
        client,
        monkeypatch,
        "empty-update@example.com",
    )

    created = create_organization(
        client,
        headers,
        "Empty Update Store",
        "empty-update-store@example.com",
    )

    organization_id = created.json()["id"]

    response = client.patch(
        f"/api/v1/organizations/{organization_id}",
        json={},
        headers=organization_headers(headers, organization_id),
    )

    assert response.status_code == 400


def test_delete_organization_as_owner(
    client,
    monkeypatch,
):
    headers = create_authenticated_user(
        client,
        monkeypatch,
        "delete-owner@example.com",
    )

    created = create_organization(
        client,
        headers,
        "Delete Store",
        "delete-store@example.com",
    )

    organization_id = created.json()["id"]

    response = client.delete(
        f"/api/v1/organizations/{organization_id}",
        headers=organization_headers(headers, organization_id),
    )

    assert response.status_code == 204

    # A deactivated organization is no longer accessible.
    get_response = client.get(
        f"/api/v1/organizations/{organization_id}",
        headers=organization_headers(headers, organization_id),
    )

    assert get_response.status_code == 403


def test_delete_organization_rejects_admin(
    client,
    monkeypatch,
    test_db,
):
    headers = create_authenticated_user(
        client,
        monkeypatch,
        "delete-admin@example.com",
    )

    created = create_organization(
        client,
        headers,
        "Admin Delete Store",
        "admin-delete@example.com",
    )

    organization_id = UUID(created.json()["id"])

    with test_db() as db:
        membership = db.scalar(
            select(OrganizationMembership).where(
                OrganizationMembership.organization_id == organization_id,
            )
        )

        assert membership is not None
        membership.role = "admin"
        db.commit()

    response = client.delete(
        f"/api/v1/organizations/{organization_id}",
        headers=organization_headers(headers, organization_id),
    )

    assert response.status_code == 403


def test_invalid_organization_email(
    client,
    monkeypatch,
):
    headers = create_authenticated_user(
        client,
        monkeypatch,
        "invalid-email-owner@example.com",
    )

    response = client.post(
        "/api/v1/organizations",
        json={
            "name": "Invalid Email Store",
            "email": "not-an-email",
        },
        headers=headers,
    )

    assert response.status_code == 422


def test_invalid_organization_uuid(
    client,
    monkeypatch,
):
    headers = create_authenticated_user(
        client,
        monkeypatch,
        "invalid-uuid@example.com",
    )

    created = create_organization(
        client,
        headers,
        "UUID Test Store",
        "uuid-store@example.com",
    )

    assert created.status_code == 201

    organization_id = created.json()["id"]

    response = client.get(
        "/api/v1/organizations/not-a-uuid",
        headers=organization_headers(headers, organization_id),
    )

    assert response.status_code == 422


def test_missing_organization_header(
    client,
    monkeypatch,
):
    headers = create_authenticated_user(
        client,
        monkeypatch,
        "missing-header@example.com",
    )

    created = create_organization(
        client,
        headers,
        "Header Test Store",
        "header-store@example.com",
    )

    organization_id = created.json()["id"]

    response = client.get(
        f"/api/v1/organizations/{organization_id}",
        headers=headers,
    )

    assert response.status_code == 422


def test_inactive_membership_rejected(
    client,
    monkeypatch,
    test_db,
):
    headers = create_authenticated_user(
        client,
        monkeypatch,
        "inactive-member@example.com",
    )

    created = create_organization(
        client,
        headers,
        "Inactive Membership Store",
        "inactive-membership@example.com",
    )

    organization_id = UUID(created.json()["id"])

    with test_db() as db:
        membership = db.scalar(
            select(OrganizationMembership).where(
                OrganizationMembership.organization_id == organization_id,
            )
        )

        assert membership is not None
        membership.is_active = False
        db.commit()

    response = client.get(
        f"/api/v1/organizations/{organization_id}",
        headers=organization_headers(headers, organization_id),
    )

    assert response.status_code == 403


def test_invalid_organization_header(
    client,
    monkeypatch,
):
    headers = create_authenticated_user(
        client,
        monkeypatch,
        "invalid-header@example.com",
    )

    created = create_organization(
        client,
        headers,
        "Invalid Header Store",
        "invalid-header-store@example.com",
    )

    organization_id = created.json()["id"]

    response = client.get(
        f"/api/v1/organizations/{organization_id}",
        headers={
            **headers,
            "X-Organization-ID": "not-a-valid-uuid",
        },
    )

    assert response.status_code == 422
