from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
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
    """Build headers for organization-scoped requests."""

    return {
        **auth_headers,
        "X-Organization-ID": str(organization_id),
    }


def add_organization_member(
    test_db,
    organization_id,
    user_id,
    role,
):
    """Add a user to an organization with a specific role."""

    db = test_db()

    try:
        membership = OrganizationMembership(
            organization_id=UUID(str(organization_id)),
            user_id=user_id,
            role=role,
            is_active=True,
        )

        db.add(membership)
        db.commit()
        db.refresh(membership)

        return membership
    finally:
        db.close()


def test_create_client_success(client, test_db, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "client-owner@example.com",
    )

    organization_response = create_organization(
        client,
        auth_headers,
        "Client Test Store",
        "client-store@example.com",
    )

    assert organization_response.status_code == 201

    organization_id = organization_response.json()["id"]
    headers = organization_headers(auth_headers, organization_id)

    response = client.post(
        "/api/v1/clients",
        headers=headers,
        json={
            "name": "John Customer",
            "email": "john@example.com",
            "phone": "9876543210",
            "company": "Example Company",
        },
    )

    assert response.status_code == 201, response.text

    data = response.json()

    assert data["name"] == "John Customer"
    assert data["email"] == "john@example.com"
    assert data["phone"] == "9876543210"
    assert data["company"] == "Example Company"
    assert data["organization_id"] == organization_id
    assert data["created_by"]
    assert data["assigned_to"] is None


def test_get_client_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "get-client-owner@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Get Client Store",
        "get-client-store@example.com",
    ).json()

    headers = organization_headers(auth_headers, organization["id"])

    created = client.post(
        "/api/v1/clients",
        headers=headers,
        json={"name": "Alice Customer"},
    )

    client_id = created.json()["id"]

    response = client.get(
        f"/api/v1/clients/{client_id}",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["id"] == client_id
    assert response.json()["name"] == "Alice Customer"


def test_list_clients_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "list-client-owner@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "List Client Store",
        "list-client-store@example.com",
    ).json()

    headers = organization_headers(auth_headers, organization["id"])

    for name in ["Alice Customer", "Bob Customer", "Charlie Customer"]:
        response = client.post(
            "/api/v1/clients",
            headers=headers,
            json={"name": name},
        )
        assert response.status_code == 201

    response = client.get(
        "/api/v1/clients",
        headers=headers,
    )

    assert response.status_code == 200

    data = response.json()

    assert data["total"] == 3
    assert len(data["items"]) == 3
    assert data["skip"] == 0
    assert data["limit"] == 20


def test_update_client_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "update-client-owner@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Update Client Store",
        "update-client-store@example.com",
    ).json()

    headers = organization_headers(auth_headers, organization["id"])

    created = client.post(
        "/api/v1/clients",
        headers=headers,
        json={"name": "Original Customer"},
    )

    client_id = created.json()["id"]

    response = client.patch(
        f"/api/v1/clients/{client_id}",
        headers=headers,
        json={
            "name": "Updated Customer",
            "company": "Updated Company",
        },
    )

    assert response.status_code == 200, response.text
    assert response.json()["name"] == "Updated Customer"
    assert response.json()["company"] == "Updated Company"


def test_delete_client_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "delete-client-owner@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Delete Client Store",
        "delete-client-store@example.com",
    ).json()

    headers = organization_headers(auth_headers, organization["id"])

    created = client.post(
        "/api/v1/clients",
        headers=headers,
        json={"name": "Customer To Delete"},
    )

    client_id = created.json()["id"]

    response = client.delete(
        f"/api/v1/clients/{client_id}",
        headers=headers,
    )

    assert response.status_code == 204

    get_response = client.get(
        f"/api/v1/clients/{client_id}",
        headers=headers,
    )

    assert get_response.status_code == 404


def test_create_lead_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "lead-owner@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Lead Test Store",
        "lead-store@example.com",
    ).json()

    headers = organization_headers(auth_headers, organization["id"])

    response = client.post(
        "/api/v1/leads",
        headers=headers,
        json={
            "name": "Michael Prospect",
            "email": "michael@example.com",
            "phone": "9876543210",
            "company": "Prospect Company",
            "source": "website",
            "status": "new",
        },
    )

    assert response.status_code == 201, response.text

    data = response.json()

    assert data["name"] == "Michael Prospect"
    assert data["email"] == "michael@example.com"
    assert data["company"] == "Prospect Company"
    assert data["source"] == "website"
    assert data["status"] == "new"
    assert data["organization_id"] == organization["id"]
    assert data["created_by"]
    assert data["assigned_to"] is None
    assert data["converted_client_id"] is None


def test_get_lead_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "get-lead-owner@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Get Lead Store",
        "get-lead-store@example.com",
    ).json()

    headers = organization_headers(auth_headers, organization["id"])

    created = client.post(
        "/api/v1/leads",
        headers=headers,
        json={"name": "Alice Prospect"},
    )

    lead_id = created.json()["id"]

    response = client.get(
        f"/api/v1/leads/{lead_id}",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["id"] == lead_id
    assert response.json()["name"] == "Alice Prospect"


def test_list_leads_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "list-lead-owner@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "List Lead Store",
        "list-lead-store@example.com",
    ).json()

    headers = organization_headers(auth_headers, organization["id"])

    for name in ["Alice Prospect", "Bob Prospect", "Charlie Prospect"]:
        response = client.post(
            "/api/v1/leads",
            headers=headers,
            json={"name": name},
        )
        assert response.status_code == 201

    response = client.get(
        "/api/v1/leads",
        headers=headers,
    )

    assert response.status_code == 200

    data = response.json()

    assert data["total"] == 3
    assert len(data["items"]) == 3
    assert data["skip"] == 0
    assert data["limit"] == 20


def test_update_lead_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "update-lead-owner@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Update Lead Store",
        "update-lead-store@example.com",
    ).json()

    headers = organization_headers(auth_headers, organization["id"])

    created = client.post(
        "/api/v1/leads",
        headers=headers,
        json={"name": "Original Prospect"},
    )

    lead_id = created.json()["id"]

    response = client.patch(
        f"/api/v1/leads/{lead_id}",
        headers=headers,
        json={
            "name": "Updated Prospect",
            "status": "qualified",
        },
    )

    assert response.status_code == 200, response.text
    assert response.json()["name"] == "Updated Prospect"
    assert response.json()["status"] == "qualified"


def test_delete_lead_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "delete-lead-owner@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Delete Lead Store",
        "delete-lead-store@example.com",
    ).json()

    headers = organization_headers(auth_headers, organization["id"])

    created = client.post(
        "/api/v1/leads",
        headers=headers,
        json={"name": "Prospect To Delete"},
    )

    lead_id = created.json()["id"]

    response = client.delete(
        f"/api/v1/leads/{lead_id}",
        headers=headers,
    )

    assert response.status_code == 204

    get_response = client.get(
        f"/api/v1/leads/{lead_id}",
        headers=headers,
    )

    assert get_response.status_code == 404


def test_client_cross_organization_access_forbidden(
    client,
    monkeypatch,
):
    owner_a_headers = create_authenticated_user(
        client,
        monkeypatch,
        "owner-a@example.com",
    )

    organization_a = create_organization(
        client,
        owner_a_headers,
        "Organization A",
        "organization-a@example.com",
    ).json()

    headers_a = organization_headers(
        owner_a_headers,
        organization_a["id"],
    )

    created = client.post(
        "/api/v1/clients",
        headers=headers_a,
        json={"name": "Organization A Client"},
    )

    assert created.status_code == 201
    client_id = created.json()["id"]

    owner_b_headers = create_authenticated_user(
        client,
        monkeypatch,
        "owner-b@example.com",
    )

    organization_b = create_organization(
        client,
        owner_b_headers,
        "Organization B",
        "organization-b@example.com",
    ).json()

    headers_b = organization_headers(
        owner_b_headers,
        organization_b["id"],
    )

    response = client.get(
        f"/api/v1/clients/{client_id}",
        headers=headers_b,
    )

    assert response.status_code == 404


def test_manager_can_create_update_but_cannot_delete_client(
    client,
    test_db,
    monkeypatch,
):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "manager-test-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Manager Test Store",
        "manager-test-store@example.com",
    ).json()

    organization_id = organization["id"]

    manager_headers = create_authenticated_user(
        client,
        monkeypatch,
        "manager@example.com",
    )

    manager_db = test_db()
    try:
        manager = manager_db.query(User).filter_by(email="manager@example.com").first()
        manager_id = manager.id
    finally:
        manager_db.close()

    add_organization_member(
        test_db,
        organization_id,
        manager_id,
        "manager",
    )

    headers = organization_headers(
        manager_headers,
        organization_id,
    )

    created = client.post(
        "/api/v1/clients",
        headers=headers,
        json={"name": "Manager Created Client"},
    )

    assert created.status_code == 201, created.text

    client_id = created.json()["id"]

    updated = client.patch(
        f"/api/v1/clients/{client_id}",
        headers=headers,
        json={"name": "Manager Updated Client"},
    )

    assert updated.status_code == 200, updated.text

    deleted = client.delete(
        f"/api/v1/clients/{client_id}",
        headers=headers,
    )

    assert deleted.status_code == 403


def test_staff_can_view_but_cannot_modify_clients(
    client,
    test_db,
    monkeypatch,
):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "staff-test-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Staff Test Store",
        "staff-test-store@example.com",
    ).json()

    organization_id = organization["id"]

    created = client.post(
        "/api/v1/clients",
        headers=organization_headers(owner_headers, organization_id),
        json={"name": "Existing Client"},
    )

    assert created.status_code == 201, created.text
    client_id = created.json()["id"]

    staff_headers = create_authenticated_user(
        client,
        monkeypatch,
        "staff@example.com",
    )

    staff_db = test_db()
    try:
        staff = staff_db.query(User).filter_by(email="staff@example.com").first()
        staff_id = staff.id
    finally:
        staff_db.close()

    add_organization_member(
        test_db,
        organization_id,
        staff_id,
        "staff",
    )

    headers = organization_headers(staff_headers, organization_id)

    viewed = client.get(
        f"/api/v1/clients/{client_id}",
        headers=headers,
    )
    assert viewed.status_code == 200

    created_by_staff = client.post(
        "/api/v1/clients",
        headers=headers,
        json={"name": "Staff Created Client"},
    )
    assert created_by_staff.status_code == 403

    updated = client.patch(
        f"/api/v1/clients/{client_id}",
        headers=headers,
        json={"name": "Staff Updated Client"},
    )
    assert updated.status_code == 403

    deleted = client.delete(
        f"/api/v1/clients/{client_id}",
        headers=headers,
    )
    assert deleted.status_code == 403


def test_create_client_with_non_member_assignment_rejected(
    client,
    test_db,
    monkeypatch,
):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "assignment-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Assignment Test Store",
        "assignment-store@example.com",
    ).json()

    organization_id = organization["id"]

    create_authenticated_user(
        client,
        monkeypatch,
        "outsider@example.com",
    )

    outsider_db = test_db()
    try:
        outsider = outsider_db.query(User).filter_by(email="outsider@example.com").first()
        outsider_id = outsider.id
    finally:
        outsider_db.close()

    response = client.post(
        "/api/v1/clients",
        headers=organization_headers(
            owner_headers,
            organization_id,
        ),
        json={
            "name": "Invalid Assignment Client",
            "assigned_to": str(outsider_id),
        },
    )

    assert response.status_code == 422


def test_list_leads_search_and_status_filter(
    client,
    monkeypatch,
):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "lead-filter-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Lead Filter Store",
        "lead-filter-store@example.com",
    ).json()

    headers = organization_headers(
        owner_headers,
        organization["id"],
    )

    first = client.post(
        "/api/v1/leads",
        headers=headers,
        json={
            "name": "Alpha Technologies",
            "company": "Alpha Technologies",
            "status": "new",
        },
    )
    assert first.status_code == 201, first.text

    second = client.post(
        "/api/v1/leads",
        headers=headers,
        json={
            "name": "Beta Solutions",
            "company": "Beta Solutions",
            "status": "qualified",
        },
    )
    assert second.status_code == 201, second.text

    search_response = client.get(
        "/api/v1/leads",
        headers=headers,
        params={"search": "Alpha"},
    )

    assert search_response.status_code == 200
    assert search_response.json()["total"] == 1
    assert search_response.json()["items"][0]["name"] == "Alpha Technologies"

    status_response = client.get(
        "/api/v1/leads",
        headers=headers,
        params={"status": "qualified"},
    )

    assert status_response.status_code == 200
    assert status_response.json()["total"] == 1
    assert status_response.json()["items"][0]["name"] == "Beta Solutions"


def test_list_leads_pagination(client, monkeypatch):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "lead-pagination-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Lead Pagination Store",
        "lead-pagination-store@example.com",
    ).json()

    headers = organization_headers(
        owner_headers,
        organization["id"],
    )

    for index in range(5):
        response = client.post(
            "/api/v1/leads",
            headers=headers,
            json={"name": f"Pagination Lead {index}"},
        )
        assert response.status_code == 201, response.text

    response = client.get(
        "/api/v1/leads",
        headers=headers,
        params={"skip": 1, "limit": 2},
    )

    assert response.status_code == 200
    assert response.json()["total"] == 5
    assert len(response.json()["items"]) == 2


def test_create_client_with_active_member_assignment(
    client,
    test_db,
    monkeypatch,
):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "valid-assignment-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Valid Assignment Store",
        "valid-assignment-store@example.com",
    ).json()

    organization_id = organization["id"]

    create_authenticated_user(
        client,
        monkeypatch,
        "valid-assignment-member@example.com",
    )

    member_db = test_db()
    try:
        member = (
            member_db.query(User).filter_by(email="valid-assignment-member@example.com").first()
        )
        member_id = member.id
    finally:
        member_db.close()

    add_organization_member(
        test_db,
        organization_id,
        member_id,
        "staff",
    )

    headers = organization_headers(
        owner_headers,
        organization_id,
    )

    response = client.post(
        "/api/v1/clients",
        headers=headers,
        json={
            "name": "Assigned Customer",
            "assigned_to": str(member_id),
        },
    )

    assert response.status_code == 201, response.text
    assert response.json()["assigned_to"] == str(member_id)


def test_convert_lead_to_client(client, monkeypatch):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "convert-lead-owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Lead Conversion Store",
        "lead-conversion-store@example.com",
    ).json()

    headers = organization_headers(
        owner_headers,
        organization["id"],
    )

    created = client.post(
        "/api/v1/leads",
        headers=headers,
        json={
            "name": "Conversion Customer",
            "email": "conversion@example.com",
            "phone": "9876543210",
            "company": "Conversion Company",
            "notes": "Interested in our services",
        },
    )

    assert created.status_code == 201, created.text
    lead_id = created.json()["id"]

    response = client.post(
        f"/api/v1/leads/{lead_id}/convert",
        headers=headers,
    )

    assert response.status_code == 201, response.text

    client_data = response.json()

    assert client_data["name"] == "Conversion Customer"
    assert client_data["email"] == "conversion@example.com"
    assert client_data["phone"] == "9876543210"
    assert client_data["company"] == "Conversion Company"
    assert client_data["notes"] == "Interested in our services"

    lead_response = client.get(
        f"/api/v1/leads/{lead_id}",
        headers=headers,
    )

    assert lead_response.status_code == 200
    assert lead_response.json()["status"] == "converted"
    assert lead_response.json()["converted_client_id"] == client_data["id"]

    duplicate_response = client.post(
        f"/api/v1/leads/{lead_id}/convert",
        headers=headers,
    )

    assert duplicate_response.status_code == 409
