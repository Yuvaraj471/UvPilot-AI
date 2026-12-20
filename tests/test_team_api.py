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
    """Create an isolated SQLite database for each test."""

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


def login_user(client, email):
    """Log in an existing verified test user."""

    response = client.post(
        "/api/v1/auth/login",
        json={
            "email": email,
            "password": "StrongPass123!",
        },
    )

    assert response.status_code == 200, response.text

    return {
        "Authorization": f"Bearer {response.json()['access_token']}",
    }


def create_organization(client, auth_headers, name, email):
    """Create an organization through the API."""

    return client.post(
        "/api/v1/organizations",
        json={
            "name": name,
            "email": email,
        },
        headers=auth_headers,
    )


def organization_headers(auth_headers, organization_id):
    """Build organization-scoped request headers."""

    return {
        **auth_headers,
        "X-Organization-ID": str(organization_id),
    }


def add_organization_member(
    test_db,
    organization_id,
    email,
    role,
):
    """Add an existing user to an organization."""

    with test_db() as db:
        user = db.scalar(select(User).where(User.email == email))

        if user is None:
            raise ValueError("Test user not found.")

        membership = OrganizationMembership(
            organization_id=UUID(str(organization_id)),
            user_id=user.id,
            role=role,
            is_active=True,
        )

        db.add(membership)
        db.commit()
        db.refresh(membership)

        return membership.id


def test_owner_can_list_team_members(client, monkeypatch):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "team-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Team Test Organization",
        "team-org@example.com",
    )
    assert organization.status_code == 201

    organization_id = organization.json()["id"]
    headers = organization_headers(owner_headers, organization_id)

    response = client.get(
        f"/api/v1/organizations/{organization_id}/members",
        headers=headers,
    )

    assert response.status_code == 200
    data = response.json()

    assert data["total"] == 1
    assert len(data["members"]) == 1
    assert data["members"][0]["email"] == "team-owner@example.com"
    assert data["members"][0]["role"] == "owner"


def test_owner_can_retrieve_team_member(client, monkeypatch):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "team-view-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Member View Organization",
        "member-view-org@example.com",
    )
    assert organization.status_code == 201

    organization_id = organization.json()["id"]
    headers = organization_headers(owner_headers, organization_id)

    listing = client.get(
        f"/api/v1/organizations/{organization_id}/members",
        headers=headers,
    )

    assert listing.status_code == 200
    member_id = listing.json()["members"][0]["id"]

    response = client.get(
        f"/api/v1/organizations/{organization_id}/members/{member_id}",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["email"] == "team-view-owner@example.com"
    assert response.json()["role"] == "owner"


def test_owner_can_update_member_profile(client, monkeypatch, test_db):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "profile-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Profile Test Organization",
        "profile-org@example.com",
    )
    organization_id = organization.json()["id"]

    create_authenticated_user(
        client,
        monkeypatch,
        "profile-member@example.com",
    )

    member_id = add_organization_member(
        test_db,
        organization_id,
        "profile-member@example.com",
        "staff",
    )

    headers = organization_headers(owner_headers, organization_id)

    response = client.patch(
        f"/api/v1/organizations/{organization_id}/members/{member_id}/profile",
        headers=headers,
        json={
            "job_title": "AI Engineer",
            "department": "Engineering",
            "phone": "+919876543210",
            "employment_type": "full_time",
        },
    )

    assert response.status_code == 200
    data = response.json()

    assert data["user_id"] is not None
    assert data["email"] == "profile-member@example.com"
    assert data["job_title"] == "AI Engineer"
    assert data["department"] == "Engineering"
    assert data["phone"] == "+919876543210"
    assert data["employment_type"] == "full_time"


def test_profile_update_normalizes_blank_text(client, monkeypatch, test_db):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "normalize-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Normalize Organization",
        "normalize-org@example.com",
    )
    organization_id = organization.json()["id"]

    create_authenticated_user(
        client,
        monkeypatch,
        "normalize-member@example.com",
    )

    member_id = add_organization_member(
        test_db,
        organization_id,
        "normalize-member@example.com",
        "staff",
    )

    headers = organization_headers(owner_headers, organization_id)

    response = client.patch(
        f"/api/v1/organizations/{organization_id}/members/{member_id}/profile",
        headers=headers,
        json={"job_title": "   "},
    )

    assert response.status_code == 200
    assert response.json()["job_title"] is None


def test_empty_profile_update_is_rejected(client, monkeypatch, test_db):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "empty-profile-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Empty Profile Organization",
        "empty-profile-org@example.com",
    )
    organization_id = organization.json()["id"]

    create_authenticated_user(
        client,
        monkeypatch,
        "empty-profile-member@example.com",
    )

    member_id = add_organization_member(
        test_db,
        organization_id,
        "empty-profile-member@example.com",
        "staff",
    )

    headers = organization_headers(owner_headers, organization_id)

    response = client.patch(
        f"/api/v1/organizations/{organization_id}/members/{member_id}/profile",
        headers=headers,
        json={},
    )

    assert response.status_code == 422


def test_invalid_employment_type_is_rejected(client, monkeypatch, test_db):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "invalid-type-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Invalid Type Organization",
        "invalid-type-org@example.com",
    )
    organization_id = organization.json()["id"]

    create_authenticated_user(
        client,
        monkeypatch,
        "invalid-type-member@example.com",
    )

    member_id = add_organization_member(
        test_db,
        organization_id,
        "invalid-type-member@example.com",
        "staff",
    )

    headers = organization_headers(owner_headers, organization_id)

    response = client.patch(
        f"/api/v1/organizations/{organization_id}/members/{member_id}/profile",
        headers=headers,
        json={"employment_type": "permanent"},
    )

    assert response.status_code == 422


def test_owner_can_change_member_role(client, monkeypatch, test_db):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "role-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Role Test Organization",
        "role-org@example.com",
    )
    organization_id = organization.json()["id"]

    create_authenticated_user(
        client,
        monkeypatch,
        "role-member@example.com",
    )

    member_id = add_organization_member(
        test_db,
        organization_id,
        "role-member@example.com",
        "staff",
    )

    headers = organization_headers(owner_headers, organization_id)

    response = client.patch(
        f"/api/v1/organizations/{organization_id}/members/{member_id}/role",
        headers=headers,
        json={"role": "manager"},
    )

    assert response.status_code == 200
    assert response.json()["role"] == "manager"


def test_admin_cannot_assign_admin_role(client, monkeypatch, test_db):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "admin-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Admin Role Organization",
        "admin-role-org@example.com",
    )
    organization_id = organization.json()["id"]

    create_authenticated_user(
        client,
        monkeypatch,
        "role-admin@example.com",
    )

    create_authenticated_user(
        client,
        monkeypatch,
        "role-staff@example.com",
    )

    add_organization_member(
        test_db,
        organization_id,
        "role-admin@example.com",
        "admin",
    )

    staff_id = add_organization_member(
        test_db,
        organization_id,
        "role-staff@example.com",
        "staff",
    )

    admin_headers = {
        **login_user(client, "role-admin@example.com"),
        "X-Organization-ID": str(organization_id),
    }

    response = client.patch(
        f"/api/v1/organizations/{organization_id}/members/{staff_id}/role",
        headers=admin_headers,
        json={"role": "admin"},
    )

    assert response.status_code == 403


def test_manager_cannot_change_member_role(client, monkeypatch, test_db):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "manager-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Manager Role Organization",
        "manager-role-org@example.com",
    )
    organization_id = organization.json()["id"]

    create_authenticated_user(
        client,
        monkeypatch,
        "manager-user@example.com",
    )

    create_authenticated_user(
        client,
        monkeypatch,
        "manager-target@example.com",
    )

    add_organization_member(
        test_db,
        organization_id,
        "manager-user@example.com",
        "manager",
    )

    target_id = add_organization_member(
        test_db,
        organization_id,
        "manager-target@example.com",
        "staff",
    )

    manager_headers = {
        **login_user(client, "manager-user@example.com"),
        "X-Organization-ID": str(organization_id),
    }

    response = client.patch(
        f"/api/v1/organizations/{organization_id}/members/{target_id}/role",
        headers=manager_headers,
        json={"role": "staff"},
    )

    assert response.status_code == 403


def test_owner_cannot_change_own_role(client, monkeypatch):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "self-role-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Owner Self Role Organization",
        "owner-self-role-org@example.com",
    )
    organization_id = organization.json()["id"]

    headers = organization_headers(owner_headers, organization_id)

    listing = client.get(
        f"/api/v1/organizations/{organization_id}/members",
        headers=headers,
    )

    owner_id = listing.json()["members"][0]["id"]

    response = client.patch(
        f"/api/v1/organizations/{organization_id}/members/{owner_id}/role",
        headers=headers,
        json={"role": "manager"},
    )

    assert response.status_code == 403


def test_admin_cannot_modify_another_admin(client, monkeypatch, test_db):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "admin-protection-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Admin Protection Organization",
        "admin-protection-org@example.com",
    )
    organization_id = organization.json()["id"]

    create_authenticated_user(
        client,
        monkeypatch,
        "first-admin@example.com",
    )

    create_authenticated_user(
        client,
        monkeypatch,
        "second-admin@example.com",
    )

    add_organization_member(
        test_db,
        organization_id,
        "first-admin@example.com",
        "admin",
    )

    second_admin_id = add_organization_member(
        test_db,
        organization_id,
        "second-admin@example.com",
        "admin",
    )

    admin_headers = {
        **login_user(client, "first-admin@example.com"),
        "X-Organization-ID": str(organization_id),
    }

    response = client.patch(
        f"/api/v1/organizations/{organization_id}/members/{second_admin_id}/role",
        headers=admin_headers,
        json={"role": "manager"},
    )

    assert response.status_code == 403


def test_staff_cannot_change_member_role(client, monkeypatch, test_db):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "staff-protection-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Staff Protection Organization",
        "staff-protection-org@example.com",
    )
    organization_id = organization.json()["id"]

    create_authenticated_user(
        client,
        monkeypatch,
        "protected-staff@example.com",
    )

    create_authenticated_user(
        client,
        monkeypatch,
        "protected-target@example.com",
    )

    add_organization_member(
        test_db,
        organization_id,
        "protected-staff@example.com",
        "staff",
    )

    target_id = add_organization_member(
        test_db,
        organization_id,
        "protected-target@example.com",
        "staff",
    )

    staff_headers = {
        **login_user(client, "protected-staff@example.com"),
        "X-Organization-ID": str(organization_id),
    }

    response = client.patch(
        f"/api/v1/organizations/{organization_id}/members/{target_id}/role",
        headers=staff_headers,
        json={"role": "manager"},
    )

    assert response.status_code == 403


def test_owner_can_deactivate_member(client, monkeypatch, test_db):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "deactivate-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Deactivate Organization",
        "deactivate-org@example.com",
    )
    organization_id = organization.json()["id"]

    create_authenticated_user(
        client,
        monkeypatch,
        "deactivate-staff@example.com",
    )

    member_id = add_organization_member(
        test_db,
        organization_id,
        "deactivate-staff@example.com",
        "staff",
    )

    headers = organization_headers(owner_headers, organization_id)

    response = client.patch(
        f"/api/v1/organizations/{organization_id}/members/{member_id}/status",
        headers=headers,
        params={"is_active": False},
    )

    assert response.status_code == 200
    assert response.json()["is_active"] is False


def test_owner_can_reactivate_member(client, monkeypatch, test_db):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "reactivate-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Reactivate Organization",
        "reactivate-org@example.com",
    )
    organization_id = organization.json()["id"]

    create_authenticated_user(
        client,
        monkeypatch,
        "reactivate-staff@example.com",
    )

    member_id = add_organization_member(
        test_db,
        organization_id,
        "reactivate-staff@example.com",
        "staff",
    )

    with test_db() as db:
        membership = db.scalar(
            select(OrganizationMembership).where(OrganizationMembership.id == UUID(str(member_id)))
        )
        membership.is_active = False
        db.commit()

    headers = organization_headers(owner_headers, organization_id)

    response = client.patch(
        f"/api/v1/organizations/{organization_id}/members/{member_id}/status",
        headers=headers,
        params={"is_active": True},
    )

    assert response.status_code == 200
    assert response.json()["is_active"] is True


def test_owner_cannot_deactivate_own_membership(client, monkeypatch):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "self-deactivate-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Self Deactivation Organization",
        "self-deactivate-org@example.com",
    )
    organization_id = organization.json()["id"]

    headers = organization_headers(owner_headers, organization_id)

    listing = client.get(
        f"/api/v1/organizations/{organization_id}/members",
        headers=headers,
    )

    owner_id = listing.json()["members"][0]["id"]

    response = client.patch(
        f"/api/v1/organizations/{organization_id}/members/{owner_id}/status",
        headers=headers,
        params={"is_active": False},
    )

    assert response.status_code == 403


def test_admin_cannot_deactivate_own_membership(
    client,
    monkeypatch,
    test_db,
):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "admin-self-deactivate-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Admin Self Deactivation Organization",
        "admin-self-deactivate-org@example.com",
    )
    organization_id = organization.json()["id"]

    create_authenticated_user(
        client,
        monkeypatch,
        "self-deactivate-admin@example.com",
    )

    admin_id = add_organization_member(
        test_db,
        organization_id,
        "self-deactivate-admin@example.com",
        "admin",
    )

    admin_headers = {
        **login_user(client, "self-deactivate-admin@example.com"),
        "X-Organization-ID": str(organization_id),
    }

    response = client.patch(
        f"/api/v1/organizations/{organization_id}/members/{admin_id}/status",
        headers=admin_headers,
        params={"is_active": False},
    )

    assert response.status_code == 403


def test_repeated_member_status_change_returns_conflict(
    client,
    monkeypatch,
    test_db,
):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "repeat-status-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Repeated Status Organization",
        "repeat-status-org@example.com",
    )
    organization_id = organization.json()["id"]

    create_authenticated_user(
        client,
        monkeypatch,
        "repeat-status-staff@example.com",
    )

    member_id = add_organization_member(
        test_db,
        organization_id,
        "repeat-status-staff@example.com",
        "staff",
    )

    headers = organization_headers(owner_headers, organization_id)

    endpoint = f"/api/v1/organizations/{organization_id}" f"/members/{member_id}/status"

    first_response = client.patch(
        endpoint,
        headers=headers,
        params={"is_active": False},
    )

    assert first_response.status_code == 200

    second_response = client.patch(
        endpoint,
        headers=headers,
        params={"is_active": False},
    )

    assert second_response.status_code == 409


def test_member_cannot_access_another_organization(
    client,
    monkeypatch,
):
    user_headers = create_authenticated_user(
        client,
        monkeypatch,
        "isolation-user@example.com",
    )

    organization_a = create_organization(
        client,
        user_headers,
        "Isolation Organization A",
        "isolation-a@example.com",
    )
    assert organization_a.status_code == 201

    organization_b_owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "isolation-owner@example.com",
    )

    organization_b = create_organization(
        client,
        organization_b_owner_headers,
        "Isolation Organization B",
        "isolation-b@example.com",
    )
    assert organization_b.status_code == 201

    organization_b_id = organization_b.json()["id"]

    headers = organization_headers(
        user_headers,
        organization_b_id,
    )

    response = client.get(
        f"/api/v1/organizations/{organization_b_id}/members",
        headers=headers,
    )

    assert response.status_code == 403


def test_organization_header_mismatch_is_rejected(
    client,
    monkeypatch,
):
    user_headers = create_authenticated_user(
        client,
        monkeypatch,
        "mismatch-owner@example.com",
    )

    organization_a = create_organization(
        client,
        user_headers,
        "Mismatch Organization A",
        "mismatch-a@example.com",
    )
    assert organization_a.status_code == 201

    organization_b = create_organization(
        client,
        user_headers,
        "Mismatch Organization B",
        "mismatch-b@example.com",
    )
    assert organization_b.status_code == 201

    organization_a_id = organization_a.json()["id"]
    organization_b_id = organization_b.json()["id"]

    headers = organization_headers(
        user_headers,
        organization_a_id,
    )

    response = client.get(
        f"/api/v1/organizations/{organization_b_id}/members",
        headers=headers,
    )

    assert response.status_code == 404
