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


def add_organization_member(test_db, organization_id, user_id, role):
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


def create_client(client, headers, name="Test Client"):
    """Create a CRM client for invoice testing."""

    return client.post(
        "/api/v1/clients",
        json={"name": name},
        headers=headers,
    )


def test_create_invoice_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "invoice_owner@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Invoice Test Agency",
        "invoice_agency@example.com",
    )

    assert organization.status_code == 201, organization.text

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    client_response = create_client(
        client,
        headers,
        "Invoice Test Client",
    )

    assert client_response.status_code == 201, client_response.text

    response = client.post(
        "/api/v1/invoices",
        json={
            "client_id": client_response.json()["id"],
            "issue_date": "2026-12-21",
            "due_date": "2027-01-20",
            "tax_amount": "180.00",
            "currency": "INR",
            "notes": "December service invoice",
            "items": [
                {
                    "description": "Website Development",
                    "quantity": "2",
                    "unit_price": "1000.00",
                },
                {
                    "description": "SEO Optimization",
                    "quantity": "1",
                    "unit_price": "500.00",
                },
            ],
        },
        headers=headers,
    )

    assert response.status_code == 201, response.text

    data = response.json()

    assert data["organization_id"] == organization.json()["id"]
    assert data["client_id"] == client_response.json()["id"]
    assert data["subtotal"] == "2500.00"
    assert data["tax_amount"] == "180.00"
    assert data["total_amount"] == "2680.00"
    assert data["amount_paid"] == "0.00"
    assert data["currency"] == "INR"
    assert data["status"] == "draft"
    assert len(data["items"]) == 2
    assert {item["description"] for item in data["items"]} == {
        "Website Development",
        "SEO Optimization",
    }


def test_create_invoice_requires_items(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "invoice_no_items@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "No Items Agency",
        "no_items_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    client_response = create_client(client, headers)
    assert client_response.status_code == 201

    response = client.post(
        "/api/v1/invoices",
        json={
            "client_id": client_response.json()["id"],
            "issue_date": "2026-12-21",
            "due_date": "2027-01-20",
            "items": [],
        },
        headers=headers,
    )

    assert response.status_code == 422


def test_create_invoice_rejects_invalid_date_range(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "invoice_dates@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Invoice Dates Agency",
        "invoice_dates_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    client_response = create_client(client, headers)
    assert client_response.status_code == 201

    response = client.post(
        "/api/v1/invoices",
        json={
            "client_id": client_response.json()["id"],
            "issue_date": "2026-12-21",
            "due_date": "2026-12-20",
            "items": [
                {
                    "description": "Development",
                    "quantity": "1",
                    "unit_price": "1000.00",
                },
            ],
        },
        headers=headers,
    )

    assert response.status_code == 422


def test_create_invoice_rejects_invalid_item_quantity(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "invoice_quantity@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Invoice Quantity Agency",
        "invoice_quantity_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    client_response = create_client(client, headers)
    assert client_response.status_code == 201

    response = client.post(
        "/api/v1/invoices",
        json={
            "client_id": client_response.json()["id"],
            "issue_date": "2026-12-21",
            "due_date": "2027-01-20",
            "items": [
                {
                    "description": "Development",
                    "quantity": "0",
                    "unit_price": "1000.00",
                },
            ],
        },
        headers=headers,
    )

    assert response.status_code == 422


def test_get_invoice_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "invoice_get@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Invoice Get Agency",
        "invoice_get_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    client_response = create_client(client, headers)
    assert client_response.status_code == 201

    created = client.post(
        "/api/v1/invoices",
        json={
            "client_id": client_response.json()["id"],
            "issue_date": "2026-12-21",
            "due_date": "2027-01-20",
            "items": [
                {
                    "description": "Website Development",
                    "quantity": "1",
                    "unit_price": "2500.00",
                },
            ],
        },
        headers=headers,
    )

    assert created.status_code == 201, created.text

    invoice_id = created.json()["id"]

    response = client.get(
        f"/api/v1/invoices/{invoice_id}",
        headers=headers,
    )

    assert response.status_code == 200, response.text
    assert response.json()["id"] == invoice_id
    assert response.json()["total_amount"] == "2500.00"
    assert len(response.json()["items"]) == 1


def test_get_invoice_not_found(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "invoice_missing@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Invoice Missing Agency",
        "invoice_missing_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    response = client.get(
        "/api/v1/invoices/00000000-0000-0000-0000-000000000000",
        headers=headers,
    )

    assert response.status_code == 404


def test_invoice_not_accessible_from_another_organization(
    client,
    monkeypatch,
):
    owner_a_headers = create_authenticated_user(
        client,
        monkeypatch,
        "invoice_isolation_a@example.com",
    )

    organization_a = create_organization(
        client,
        owner_a_headers,
        "Invoice Agency A",
        "invoice_agency_a@example.com",
    )

    headers_a = organization_headers(
        owner_a_headers,
        organization_a.json()["id"],
    )

    client_response = create_client(client, headers_a)
    assert client_response.status_code == 201

    invoice = client.post(
        "/api/v1/invoices",
        json={
            "client_id": client_response.json()["id"],
            "issue_date": "2026-12-21",
            "due_date": "2027-01-20",
            "items": [
                {
                    "description": "Private Service",
                    "quantity": "1",
                    "unit_price": "1500.00",
                },
            ],
        },
        headers=headers_a,
    )

    assert invoice.status_code == 201, invoice.text

    owner_b_headers = create_authenticated_user(
        client,
        monkeypatch,
        "invoice_isolation_b@example.com",
    )

    organization_b = create_organization(
        client,
        owner_b_headers,
        "Invoice Agency B",
        "invoice_agency_b@example.com",
    )

    headers_b = organization_headers(
        owner_b_headers,
        organization_b.json()["id"],
    )

    response = client.get(
        f"/api/v1/invoices/{invoice.json()['id']}",
        headers=headers_b,
    )

    assert response.status_code == 404


def test_list_invoices_with_pagination(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "invoice_list@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Invoice List Agency",
        "invoice_list_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    client_response = create_client(client, headers)
    assert client_response.status_code == 201

    client_id = client_response.json()["id"]

    for index in range(3):
        response = client.post(
            "/api/v1/invoices",
            json={
                "client_id": client_id,
                "issue_date": "2026-12-21",
                "due_date": "2027-01-20",
                "items": [
                    {
                        "description": f"Service {index}",
                        "quantity": "1",
                        "unit_price": "1000.00",
                    },
                ],
            },
            headers=headers,
        )

        assert response.status_code == 201, response.text

    response = client.get(
        "/api/v1/invoices?skip=0&limit=2",
        headers=headers,
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["total"] == 3
    assert len(data["items"]) == 2
    assert data["skip"] == 0
    assert data["limit"] == 2

    next_page = client.get(
        "/api/v1/invoices?skip=2&limit=2",
        headers=headers,
    )

    assert next_page.status_code == 200
    assert next_page.json()["total"] == 3
    assert len(next_page.json()["items"]) == 1


def test_list_invoices_filters_by_status(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "invoice_status@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Invoice Status Agency",
        "invoice_status_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    client_response = create_client(client, headers)
    assert client_response.status_code == 201

    response = client.post(
        "/api/v1/invoices",
        json={
            "client_id": client_response.json()["id"],
            "issue_date": "2026-12-21",
            "due_date": "2027-01-20",
            "items": [
                {
                    "description": "Development",
                    "quantity": "1",
                    "unit_price": "2000.00",
                },
            ],
        },
        headers=headers,
    )

    assert response.status_code == 201

    filtered = client.get(
        "/api/v1/invoices?status=draft",
        headers=headers,
    )

    assert filtered.status_code == 200
    assert filtered.json()["total"] == 1
    assert filtered.json()["items"][0]["status"] == "draft"

    empty = client.get(
        "/api/v1/invoices?status=paid",
        headers=headers,
    )

    assert empty.status_code == 200
    assert empty.json()["total"] == 0
    assert empty.json()["items"] == []


def test_list_invoices_filters_by_client(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "invoice_client_filter@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Invoice Client Filter Agency",
        "invoice_client_filter_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    first_client = create_client(
        client,
        headers,
        "First Client",
    )
    second_client = create_client(
        client,
        headers,
        "Second Client",
    )

    assert first_client.status_code == 201
    assert second_client.status_code == 201

    for client_response in (first_client, second_client):
        response = client.post(
            "/api/v1/invoices",
            json={
                "client_id": client_response.json()["id"],
                "issue_date": "2026-12-21",
                "due_date": "2027-01-20",
                "items": [
                    {
                        "description": "Development",
                        "quantity": "1",
                        "unit_price": "1000.00",
                    },
                ],
            },
            headers=headers,
        )

        assert response.status_code == 201, response.text

    filtered = client.get(
        f"/api/v1/invoices?client_id={first_client.json()['id']}",
        headers=headers,
    )

    assert filtered.status_code == 200
    assert filtered.json()["total"] == 1
    assert filtered.json()["items"][0]["client_id"] == first_client.json()["id"]


def test_list_invoices_search_by_invoice_number(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "invoice_search@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Invoice Search Agency",
        "invoice_search_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    client_response = create_client(client, headers)
    assert client_response.status_code == 201

    created = client.post(
        "/api/v1/invoices",
        json={
            "client_id": client_response.json()["id"],
            "issue_date": "2026-12-21",
            "due_date": "2027-01-20",
            "items": [
                {
                    "description": "Development",
                    "quantity": "1",
                    "unit_price": "1500.00",
                },
            ],
        },
        headers=headers,
    )

    assert created.status_code == 201, created.text

    invoice_number = created.json()["invoice_number"]

    response = client.get(
        f"/api/v1/invoices?search={invoice_number}",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert response.json()["items"][0]["invoice_number"] == invoice_number

    missing = client.get(
        "/api/v1/invoices?search=NONEXISTENT-INVOICE",
        headers=headers,
    )

    assert missing.status_code == 200
    assert missing.json()["total"] == 0
    assert missing.json()["items"] == []


def test_staff_cannot_create_invoice(client, test_db, monkeypatch):
    owner_headers = create_authenticated_user(client, monkeypatch, "invoice_owner@example.com")
    organization_response = create_organization(
        client, owner_headers, "Invoice Organization", "invoice_org@example.com"
    )
    assert organization_response.status_code == 201
    organization_id = organization_response.json()["id"]

    owner_org_headers = organization_headers(owner_headers, organization_id)

    client_id = create_client(client, owner_org_headers)

    staff_headers = create_authenticated_user(client, monkeypatch, "invoice_staff@example.com")

    db = test_db()
    try:
        staff_user = db.scalar(select(User).where(User.email == "invoice_staff@example.com"))
        staff_user_id = staff_user.id
    finally:
        db.close()

    add_organization_member(test_db, organization_id, staff_user_id, "staff")

    staff_org_headers = organization_headers(staff_headers, organization_id)

    response = client.post(
        "/api/v1/invoices",
        headers=staff_org_headers,
        json={
            "client_id": str(client_id),
            "issue_date": "2026-12-21",
            "due_date": "2027-01-21",
            "items": [
                {
                    "description": "Consulting",
                    "quantity": "1",
                    "unit_price": "5000.00",
                }
            ],
        },
    )

    assert response.status_code == 403


def test_staff_can_read_and_list_invoices(client, test_db, monkeypatch):
    owner_headers = create_authenticated_user(client, monkeypatch, "read_owner@example.com")
    organization_response = create_organization(
        client, owner_headers, "Read Organization", "read_org@example.com"
    )
    assert organization_response.status_code == 201

    organization_id = organization_response.json()["id"]
    owner_org_headers = organization_headers(owner_headers, organization_id)

    client_response = create_client(client, owner_org_headers)
    assert client_response.status_code == 201
    client_id = client_response.json()["id"]

    invoice_response = client.post(
        "/api/v1/invoices",
        headers=owner_org_headers,
        json={
            "client_id": str(client_id),
            "issue_date": "2026-12-21",
            "due_date": "2027-01-21",
            "items": [
                {
                    "description": "Consulting",
                    "quantity": "1",
                    "unit_price": "5000.00",
                }
            ],
        },
    )
    print("INVOICE RESPONSE:", invoice_response.json())
    assert invoice_response.status_code == 201, invoice_response.json()

    invoice_id = invoice_response.json()["id"]

    staff_headers = create_authenticated_user(client, monkeypatch, "read_staff@example.com")

    db = test_db()
    try:
        staff_user = db.scalar(select(User).where(User.email == "read_staff@example.com"))
        staff_user_id = staff_user.id
    finally:
        db.close()

    add_organization_member(test_db, organization_id, staff_user_id, "staff")

    staff_org_headers = organization_headers(staff_headers, organization_id)

    detail_response = client.get(
        f"/api/v1/invoices/{invoice_id}",
        headers=staff_org_headers,
    )
    assert detail_response.status_code == 200

    list_response = client.get(
        "/api/v1/invoices",
        headers=staff_org_headers,
    )
    assert list_response.status_code == 200
    assert list_response.json()["total"] == 1


def test_update_invoice_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "invoice_update@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Invoice Update Agency",
        "invoice_update_agency@example.com",
    )

    headers = organization_headers(auth_headers, organization.json()["id"])

    client_response = create_client(client, headers)
    assert client_response.status_code == 201

    created = client.post(
        "/api/v1/invoices",
        headers=headers,
        json={
            "client_id": client_response.json()["id"],
            "issue_date": "2026-12-21",
            "due_date": "2027-01-20",
            "items": [
                {
                    "description": "Development",
                    "quantity": "1",
                    "unit_price": "1000.00",
                },
            ],
        },
    )

    assert created.status_code == 201, created.text

    response = client.put(
        f"/api/v1/invoices/{created.json()['id']}",
        headers=headers,
        json={"notes": "Updated invoice notes"},
    )

    assert response.status_code == 200, response.text
    assert response.json()["notes"] == "Updated invoice notes"
    assert response.json()["total_amount"] == "1000.00"
    assert response.json()["status"] == "draft"


def test_update_invoice_replaces_items(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "invoice_replace@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Invoice Replace Agency",
        "invoice_replace_agency@example.com",
    )

    headers = organization_headers(auth_headers, organization.json()["id"])

    client_response = create_client(client, headers)
    assert client_response.status_code == 201

    created = client.post(
        "/api/v1/invoices",
        headers=headers,
        json={
            "client_id": client_response.json()["id"],
            "issue_date": "2026-12-21",
            "due_date": "2027-01-20",
            "tax_amount": "50.00",
            "items": [
                {
                    "description": "Old Service",
                    "quantity": "1",
                    "unit_price": "500.00",
                },
            ],
        },
    )

    assert created.status_code == 201, created.text

    response = client.put(
        f"/api/v1/invoices/{created.json()['id']}",
        headers=headers,
        json={
            "items": [
                {
                    "description": "New Development",
                    "quantity": "2",
                    "unit_price": "1000.00",
                },
                {
                    "description": "Maintenance",
                    "quantity": "1",
                    "unit_price": "500.00",
                },
            ],
        },
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["subtotal"] == "2500.00"
    assert data["tax_amount"] == "50.00"
    assert data["total_amount"] == "2550.00"
    assert len(data["items"]) == 2
    assert {item["description"] for item in data["items"]} == {
        "New Development",
        "Maintenance",
    }


def test_update_invoice_rejects_invalid_date_range(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "invoice_update_dates@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Invoice Update Dates Agency",
        "invoice_update_dates_agency@example.com",
    )

    headers = organization_headers(auth_headers, organization.json()["id"])

    client_response = create_client(client, headers)
    assert client_response.status_code == 201

    created = client.post(
        "/api/v1/invoices",
        headers=headers,
        json={
            "client_id": client_response.json()["id"],
            "issue_date": "2026-12-21",
            "due_date": "2027-01-20",
            "items": [
                {
                    "description": "Development",
                    "quantity": "1",
                    "unit_price": "1000.00",
                },
            ],
        },
    )

    assert created.status_code == 201, created.text

    response = client.put(
        f"/api/v1/invoices/{created.json()['id']}",
        headers=headers,
        json={"issue_date": "2027-02-01"},
    )

    assert response.status_code == 422


def test_invoice_update_not_accessible_from_another_organization(
    client,
    monkeypatch,
):
    owner_a_headers = create_authenticated_user(
        client,
        monkeypatch,
        "invoice_update_owner_a@example.com",
    )

    organization_a = create_organization(
        client,
        owner_a_headers,
        "Invoice Update Agency A",
        "invoice_update_a@example.com",
    )

    headers_a = organization_headers(
        owner_a_headers,
        organization_a.json()["id"],
    )

    client_response = create_client(client, headers_a)
    assert client_response.status_code == 201

    invoice = client.post(
        "/api/v1/invoices",
        headers=headers_a,
        json={
            "client_id": client_response.json()["id"],
            "issue_date": "2026-12-21",
            "due_date": "2027-01-20",
            "items": [
                {
                    "description": "Private Service",
                    "quantity": "1",
                    "unit_price": "1000.00",
                },
            ],
        },
    )

    assert invoice.status_code == 201, invoice.text

    owner_b_headers = create_authenticated_user(
        client,
        monkeypatch,
        "invoice_update_owner_b@example.com",
    )

    organization_b = create_organization(
        client,
        owner_b_headers,
        "Invoice Update Agency B",
        "invoice_update_b@example.com",
    )

    headers_b = organization_headers(
        owner_b_headers,
        organization_b.json()["id"],
    )

    response = client.put(
        f"/api/v1/invoices/{invoice.json()['id']}",
        headers=headers_b,
        json={"notes": "Unauthorized update"},
    )

    assert response.status_code == 404


def test_staff_cannot_update_invoice(client, test_db, monkeypatch):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "invoice_update_owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Invoice Update Permission Agency",
        "invoice_update_permission@example.com",
    )

    organization_id = organization.json()["id"]
    owner_org_headers = organization_headers(owner_headers, organization_id)

    client_response = create_client(client, owner_org_headers)
    assert client_response.status_code == 201

    invoice = client.post(
        "/api/v1/invoices",
        headers=owner_org_headers,
        json={
            "client_id": client_response.json()["id"],
            "issue_date": "2026-12-21",
            "due_date": "2027-01-20",
            "items": [
                {
                    "description": "Development",
                    "quantity": "1",
                    "unit_price": "1000.00",
                },
            ],
        },
    )

    assert invoice.status_code == 201, invoice.text

    staff_headers = create_authenticated_user(
        client,
        monkeypatch,
        "invoice_update_staff@example.com",
    )

    db = test_db()
    try:
        staff_user = db.scalar(select(User).where(User.email == "invoice_update_staff@example.com"))
        staff_user_id = staff_user.id
    finally:
        db.close()

    add_organization_member(
        test_db,
        organization_id,
        staff_user_id,
        "staff",
    )

    staff_org_headers = organization_headers(
        staff_headers,
        organization_id,
    )

    response = client.put(
        f"/api/v1/invoices/{invoice.json()['id']}",
        headers=staff_org_headers,
        json={"notes": "Staff should not update"},
    )

    assert response.status_code == 403
