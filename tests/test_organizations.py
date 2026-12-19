from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.api.v1.auth as auth_api
import app.api.v1.organization_members as organization_members_api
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


def test_invite_organization_member_as_owner(
    client,
    monkeypatch,
):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "invitation-owner@example.com",
    )

    created = create_organization(
        client,
        owner_headers,
        "Invitation Store",
        "invitation-store@example.com",
    )

    assert created.status_code == 201

    organization_id = created.json()["id"]

    captured_email = {}

    def mock_send_invitation_email(
        to_email,
        token,
        organization_name,
        role,
    ):
        captured_email["to_email"] = to_email
        captured_email["token"] = token
        captured_email["organization_name"] = organization_name
        captured_email["role"] = role

    monkeypatch.setattr(
        organization_members_api,
        "send_organization_invitation_email",
        mock_send_invitation_email,
    )

    response = client.post(
        f"/api/v1/organizations/{organization_id}/members/invitations",
        json={
            "email": "new-member@example.com",
            "role": "staff",
        },
        headers=organization_headers(
            owner_headers,
            organization_id,
        ),
    )

    assert response.status_code == 201, response.text

    data = response.json()

    assert data["email"] == "new-member@example.com"
    assert data["role"] == "staff"
    assert data["organization_id"] == organization_id
    assert data["accepted_at"] is None
    assert data["revoked_at"] is None

    assert captured_email["to_email"] == "new-member@example.com"
    assert captured_email["token"]
    assert captured_email["organization_name"] == "Invitation Store"
    assert captured_email["role"] == "staff"

    # The raw invitation token must never appear in the API response.
    assert captured_email["token"] not in response.text


def test_admin_cannot_invite_another_admin(
    client,
    monkeypatch,
    test_db,
):
    from app.models.user import User

    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "admin-invitation-owner@example.com",
    )

    created = create_organization(
        client,
        owner_headers,
        "Admin Invitation Store",
        "admin-invitation-store@example.com",
    )

    assert created.status_code == 201
    organization_id = created.json()["id"]

    admin_headers = create_authenticated_user(
        client,
        monkeypatch,
        "admin-inviter@example.com",
    )

    with test_db() as db:
        admin_user = db.scalar(select(User).where(User.email == "admin-inviter@example.com"))

        assert admin_user is not None

        admin_membership = OrganizationMembership(
            user_id=admin_user.id,
            organization_id=UUID(organization_id),
            role="admin",
            is_active=True,
        )

        db.add(admin_membership)
        db.commit()

    response = client.post(
        f"/api/v1/organizations/{organization_id}/members/invitations",
        json={
            "email": "another-admin@example.com",
            "role": "admin",
        },
        headers=organization_headers(
            admin_headers,
            organization_id,
        ),
    )

    assert response.status_code == 403
    assert response.json()["detail"] == ("Administrators cannot invite other administrators.")


def test_manager_cannot_invite_organization_member(
    client,
    monkeypatch,
    test_db,
):
    from app.models.user import User

    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "manager-invitation-owner@example.com",
    )

    created = create_organization(
        client,
        owner_headers,
        "Manager Invitation Store",
        "manager-invitation-store@example.com",
    )

    assert created.status_code == 201
    organization_id = created.json()["id"]

    manager_headers = create_authenticated_user(
        client,
        monkeypatch,
        "manager-inviter@example.com",
    )

    with test_db() as db:
        manager_user = db.scalar(select(User).where(User.email == "manager-inviter@example.com"))

        assert manager_user is not None

        db.add(
            OrganizationMembership(
                user_id=manager_user.id,
                organization_id=UUID(organization_id),
                role="manager",
                is_active=True,
            )
        )
        db.commit()

    response = client.post(
        f"/api/v1/organizations/{organization_id}/members/invitations",
        json={
            "email": "new-staff@example.com",
            "role": "staff",
        },
        headers=organization_headers(
            manager_headers,
            organization_id,
        ),
    )

    assert response.status_code == 403


def test_duplicate_pending_invitation_is_rejected(
    client,
    monkeypatch,
):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "duplicate-invitation-owner@example.com",
    )

    created = create_organization(
        client,
        owner_headers,
        "Duplicate Invitation Store",
        "duplicate-invitation-store@example.com",
    )

    assert created.status_code == 201
    organization_id = created.json()["id"]

    monkeypatch.setattr(
        organization_members_api,
        "send_organization_invitation_email",
        lambda **kwargs: None,
    )

    invitation_url = f"/api/v1/organizations/{organization_id}/members/invitations"

    payload = {
        "email": "duplicate-member@example.com",
        "role": "staff",
    }

    headers = organization_headers(
        owner_headers,
        organization_id,
    )

    first_response = client.post(
        invitation_url,
        json=payload,
        headers=headers,
    )

    assert first_response.status_code == 201, first_response.text

    second_response = client.post(
        invitation_url,
        json=payload,
        headers=headers,
    )

    assert second_response.status_code == 409


def test_invitation_rejected_for_existing_active_member(
    client,
    monkeypatch,
    test_db,
):
    from app.models.user import User

    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "existing-member-owner@example.com",
    )

    created = create_organization(
        client,
        owner_headers,
        "Existing Member Store",
        "existing-member-store@example.com",
    )

    assert created.status_code == 201
    organization_id = created.json()["id"]

    create_authenticated_user(
        client,
        monkeypatch,
        "existing-member@example.com",
    )

    with test_db() as db:
        member = db.scalar(select(User).where(User.email == "existing-member@example.com"))

        assert member is not None

        db.add(
            OrganizationMembership(
                user_id=member.id,
                organization_id=UUID(organization_id),
                role="staff",
                is_active=True,
            )
        )
        db.commit()

    monkeypatch.setattr(
        organization_members_api,
        "send_organization_invitation_email",
        lambda **kwargs: None,
    )

    response = client.post(
        f"/api/v1/organizations/{organization_id}/members/invitations",
        json={
            "email": "existing-member@example.com",
            "role": "staff",
        },
        headers=organization_headers(
            owner_headers,
            organization_id,
        ),
    )

    assert response.status_code == 409


def test_invitation_rejected_for_inactive_organization(
    client,
    monkeypatch,
    test_db,
):
    from app.models.organization import Organization

    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "inactive-invitation-owner@example.com",
    )

    created = create_organization(
        client,
        owner_headers,
        "Inactive Invitation Store",
        "inactive-invitation-store@example.com",
    )

    assert created.status_code == 201
    organization_id = created.json()["id"]

    with test_db() as db:
        organization = db.get(
            Organization,
            UUID(organization_id),
        )

        assert organization is not None

        organization.is_active = False
        db.commit()

    response = client.post(
        f"/api/v1/organizations/{organization_id}/members/invitations",
        json={
            "email": "inactive-member@example.com",
            "role": "staff",
        },
        headers=organization_headers(
            owner_headers,
            organization_id,
        ),
    )

    assert response.status_code == 403 or response.status_code == 404


def test_staff_cannot_invite_organization_member(
    client,
    monkeypatch,
    test_db,
):
    from app.models.user import User

    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "staff-invitation-owner@example.com",
    )

    created = create_organization(
        client,
        owner_headers,
        "Staff Invitation Store",
        "staff-invitation-store@example.com",
    )

    assert created.status_code == 201
    organization_id = created.json()["id"]

    staff_headers = create_authenticated_user(
        client,
        monkeypatch,
        "staff-inviter@example.com",
    )

    with test_db() as db:
        staff_user = db.scalar(select(User).where(User.email == "staff-inviter@example.com"))

        assert staff_user is not None

        db.add(
            OrganizationMembership(
                user_id=staff_user.id,
                organization_id=UUID(organization_id),
                role="staff",
                is_active=True,
            )
        )
        db.commit()

    response = client.post(
        f"/api/v1/organizations/{organization_id}/members/invitations",
        json={
            "email": "new-staff@example.com",
            "role": "staff",
        },
        headers=organization_headers(
            staff_headers,
            organization_id,
        ),
    )

    assert response.status_code == 403


def test_invitation_requires_authentication(client):
    response = client.post(
        "/api/v1/organizations/" "00000000-0000-0000-0000-000000000001/" "members/invitations",
        json={
            "email": "unauthenticated@example.com",
            "role": "staff",
        },
    )

    assert response.status_code == 401


def test_invitation_rejects_mismatched_organization_id(
    client,
    monkeypatch,
):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "mismatch-invitation-owner@example.com",
    )

    first_org = create_organization(
        client,
        owner_headers,
        "First Invitation Store",
        "first-invitation-store@example.com",
    )

    second_org = create_organization(
        client,
        owner_headers,
        "Second Invitation Store",
        "second-invitation-store@example.com",
    )

    assert first_org.status_code == 201
    assert second_org.status_code == 201

    first_organization_id = first_org.json()["id"]
    second_organization_id = second_org.json()["id"]

    response = client.post(
        f"/api/v1/organizations/{second_organization_id}/members/invitations",
        json={
            "email": "mismatch-member@example.com",
            "role": "staff",
        },
        headers=organization_headers(
            owner_headers,
            first_organization_id,
        ),
    )

    assert response.status_code == 404


def test_invitation_email_failure_returns_service_unavailable(
    client,
    monkeypatch,
    test_db,
):
    from app.models.organization_invitation import OrganizationInvitation

    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "smtp-failure-owner@example.com",
    )

    created = create_organization(
        client,
        owner_headers,
        "SMTP Failure Store",
        "smtp-failure-store@example.com",
    )

    assert created.status_code == 201
    organization_id = created.json()["id"]

    def mock_send_failure(**kwargs):
        raise RuntimeError("SMTP server unavailable")

    monkeypatch.setattr(
        organization_members_api,
        "send_organization_invitation_email",
        mock_send_failure,
    )

    response = client.post(
        f"/api/v1/organizations/{organization_id}/members/invitations",
        json={
            "email": "smtp-failure-member@example.com",
            "role": "staff",
        },
        headers=organization_headers(
            owner_headers,
            organization_id,
        ),
    )

    assert response.status_code == 503
    assert response.json()["detail"] == ("Unable to send the invitation email.")

    with test_db() as db:
        invitation = db.scalar(
            select(OrganizationInvitation).where(
                OrganizationInvitation.email == "smtp-failure-member@example.com",
                OrganizationInvitation.organization_id == UUID(organization_id),
            )
        )

        assert invitation is not None
        assert invitation.revoked_at is not None
        assert invitation.accepted_at is None


def test_revoked_invitation_allows_new_invitation(
    client,
    monkeypatch,
):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "retry-owner@example.com",
    )

    created = create_organization(
        client,
        owner_headers,
        "Retry Invitation Store",
        "retry-store@example.com",
    )

    organization_id = created.json()["id"]

    def mock_send_failure(**kwargs):
        raise RuntimeError("SMTP server unavailable")

    monkeypatch.setattr(
        organization_members_api,
        "send_organization_invitation_email",
        mock_send_failure,
    )

    failed_response = client.post(
        f"/api/v1/organizations/{organization_id}/members/invitations",
        json={
            "email": "retry-member@example.com",
            "role": "staff",
        },
        headers=organization_headers(
            owner_headers,
            organization_id,
        ),
    )

    assert failed_response.status_code == 503

    def mock_send_success(**kwargs):
        return None

    monkeypatch.setattr(
        organization_members_api,
        "send_organization_invitation_email",
        mock_send_success,
    )

    retry_response = client.post(
        f"/api/v1/organizations/{organization_id}/members/invitations",
        json={
            "email": "retry-member@example.com",
            "role": "staff",
        },
        headers=organization_headers(
            owner_headers,
            organization_id,
        ),
    )

    assert retry_response.status_code == 201
    assert retry_response.json()["email"] == "retry-member@example.com"
    assert retry_response.json()["revoked_at"] is None


def test_invitation_email_is_normalized(
    client,
    monkeypatch,
):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "normalize-owner@example.com",
    )

    created = create_organization(
        client,
        owner_headers,
        "Email Normalization Store",
        "normalize-store@example.com",
    )

    organization_id = created.json()["id"]

    monkeypatch.setattr(
        organization_members_api,
        "send_organization_invitation_email",
        lambda **kwargs: None,
    )

    response = client.post(
        f"/api/v1/organizations/{organization_id}/members/invitations",
        json={
            "email": "NewMember@Example.COM",
            "role": "staff",
        },
        headers=organization_headers(
            owner_headers,
            organization_id,
        ),
    )

    assert response.status_code == 201
    assert response.json()["email"] == "newmember@example.com"


def test_invitation_cannot_assign_owner_role(
    client,
    monkeypatch,
):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "role-owner@example.com",
    )

    created = create_organization(
        client,
        owner_headers,
        "Role Validation Store",
        "role-store@example.com",
    )

    organization_id = created.json()["id"]

    response = client.post(
        f"/api/v1/organizations/{organization_id}/members/invitations",
        json={
            "email": "new-owner@example.com",
            "role": "owner",
        },
        headers=organization_headers(
            owner_headers,
            organization_id,
        ),
    )

    assert response.status_code == 422


def test_invitation_uses_configured_expiry(
    client,
    monkeypatch,
):
    from datetime import UTC, datetime, timedelta

    from app.core.config import settings

    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "expiry-owner@example.com",
    )

    created = create_organization(
        client,
        owner_headers,
        "Expiry Test Store",
        "expiry-store@example.com",
    )

    organization_id = created.json()["id"]

    monkeypatch.setattr(
        organization_members_api,
        "send_organization_invitation_email",
        lambda **kwargs: None,
    )

    before = datetime.now(UTC)

    response = client.post(
        f"/api/v1/organizations/{organization_id}/members/invitations",
        json={
            "email": "expiry-member@example.com",
            "role": "staff",
        },
        headers=organization_headers(
            owner_headers,
            organization_id,
        ),
    )

    after = datetime.now(UTC)

    assert response.status_code == 201

    expires_at = datetime.fromisoformat(response.json()["expires_at"].replace("Z", "+00:00"))

    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=UTC)

    expected_min = before + timedelta(hours=settings.INVITATION_EXPIRE_HOURS)
    expected_max = after + timedelta(hours=settings.INVITATION_EXPIRE_HOURS)

    assert expected_min <= expires_at <= expected_max


def test_accept_organization_invitation_success(
    client,
    monkeypatch,
    test_db,
):
    from app.models.organization_invitation import OrganizationInvitation

    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "api-invitation-owner@example.com",
    )

    organization_response = create_organization(
        client,
        owner_headers,
        "API Invitation Store",
        "api-invitation-store@example.com",
    )

    assert organization_response.status_code == 201

    organization_id = organization_response.json()["id"]

    captured_email = {}

    def mock_send_invitation_email(
        to_email,
        token,
        organization_name,
        role,
    ):
        captured_email["token"] = token
        captured_email["to_email"] = to_email

    monkeypatch.setattr(
        organization_members_api,
        "send_organization_invitation_email",
        mock_send_invitation_email,
    )

    invitation_response = client.post(
        f"/api/v1/organizations/{organization_id}/members/invitations",
        json={
            "email": "api-invited-member@example.com",
            "role": "manager",
        },
        headers=organization_headers(owner_headers, organization_id),
    )

    print(
        "INVITATION RESPONSE:",
        invitation_response.status_code,
        invitation_response.text,
    )

    assert invitation_response.status_code == 201
    assert captured_email["token"]

    invited_user_headers = create_authenticated_user(
        client,
        monkeypatch,
        "api-invited-member@example.com",
    )

    acceptance_response = client.post(
        "/api/v1/organizations/invitations/accept",
        json={"token": captured_email["token"]},
        headers=invited_user_headers,
    )

    assert acceptance_response.status_code == 200

    data = acceptance_response.json()

    assert data["organization_id"] == organization_id
    assert data["role"] == "manager"
    assert data["is_active"] is True

    with test_db() as db:
        invitation = db.scalar(
            select(OrganizationInvitation).where(
                OrganizationInvitation.email == "api-invited-member@example.com",
                OrganizationInvitation.organization_id == UUID(organization_id),
            )
        )

        assert invitation is not None
        assert invitation.accepted_at is not None
        assert invitation.revoked_at is None
