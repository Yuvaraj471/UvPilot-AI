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
from app.models.invoice import Invoice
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
    """Build organization-scoped request headers."""

    return {
        **auth_headers,
        "X-Organization-ID": str(organization_id),
    }


def add_organization_member(test_db, organization_id, user_id, role):
    """Add a user to an organization."""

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


def create_owner_organization(
    client,
    monkeypatch,
    email,
    organization_name,
    organization_email,
):
    """Create an authenticated owner and organization."""

    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        email,
    )

    organization = create_organization(
        client,
        auth_headers,
        organization_name,
        organization_email,
    )

    assert organization.status_code == 201, organization.text

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    return auth_headers, organization, headers


def create_invoice(client, headers, amount="10000.00"):
    """Create and send an invoice through the API."""

    client_response = client.post(
        "/api/v1/clients",
        headers=headers,
        json={"name": "Payment Test Client"},
    )

    assert client_response.status_code == 201, client_response.text

    invoice_response = client.post(
        "/api/v1/invoices",
        headers=headers,
        json={
            "client_id": client_response.json()["id"],
            "issue_date": "2026-12-21",
            "due_date": "2027-01-20",
            "currency": "INR",
            "items": [
                {
                    "description": "Development Service",
                    "quantity": "1",
                    "unit_price": amount,
                },
            ],
        },
    )

    assert invoice_response.status_code == 201, invoice_response.text

    invoice_id = invoice_response.json()["id"]

    sent_response = client.post(
        f"/api/v1/invoices/{invoice_id}/send",
        headers=headers,
    )

    assert sent_response.status_code == 200, sent_response.text

    return invoice_response.json()


def create_payment(
    client,
    headers,
    invoice_id,
    amount="4000.00",
    payment_method="upi",
):
    """Record a payment through the API."""

    return client.post(
        "/api/v1/payments",
        headers=headers,
        json={
            "invoice_id": invoice_id,
            "amount": amount,
            "payment_date": "2026-12-21",
            "payment_method": payment_method,
            "transaction_reference": "TXN-001",
            "notes": "Test payment",
        },
    )


def test_create_payment_success(client, monkeypatch):
    _, organization, headers = create_owner_organization(
        client,
        monkeypatch,
        "payment_create@example.com",
        "Payment Create Agency",
        "payment_create_agency@example.com",
    )

    invoice = create_invoice(client, headers)

    response = create_payment(
        client,
        headers,
        invoice["id"],
    )

    assert response.status_code == 201, response.text

    data = response.json()

    assert data["invoice_id"] == invoice["id"]
    assert data["amount"] == "4000.00"
    assert data["payment_method"] == "upi"
    assert data["transaction_reference"] == "TXN-001"

    updated_invoice = client.get(
        f"/api/v1/invoices/{invoice['id']}",
        headers=headers,
    )

    assert updated_invoice.status_code == 200
    assert updated_invoice.json()["organization_id"] == organization.json()["id"]
    assert updated_invoice.json()["amount_paid"] == "4000.00"
    assert updated_invoice.json()["status"] == "partially_paid"


def test_create_payment_completes_invoice(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "payment_full@example.com",
        "Payment Full Agency",
        "payment_full_agency@example.com",
    )

    invoice = create_invoice(client, headers)

    response = create_payment(
        client,
        headers,
        invoice["id"],
        amount="10000.00",
    )

    assert response.status_code == 201, response.text

    updated_invoice = client.get(
        f"/api/v1/invoices/{invoice['id']}",
        headers=headers,
    )

    assert updated_invoice.status_code == 200
    assert updated_invoice.json()["amount_paid"] == "10000.00"
    assert updated_invoice.json()["status"] == "paid"


def test_create_multiple_partial_payments(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "payment_partial@example.com",
        "Payment Partial Agency",
        "payment_partial_agency@example.com",
    )

    invoice = create_invoice(client, headers)

    first = create_payment(
        client,
        headers,
        invoice["id"],
        amount="4000.00",
    )

    second = create_payment(
        client,
        headers,
        invoice["id"],
        amount="6000.00",
    )

    assert first.status_code == 201, first.text
    assert second.status_code == 201, second.text

    updated_invoice = client.get(
        f"/api/v1/invoices/{invoice['id']}",
        headers=headers,
    )

    assert updated_invoice.json()["amount_paid"] == "10000.00"
    assert updated_invoice.json()["status"] == "paid"


def test_create_payment_rejects_overpayment(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "payment_overpay@example.com",
        "Payment Overpay Agency",
        "payment_overpay_agency@example.com",
    )

    invoice = create_invoice(client, headers)

    response = create_payment(
        client,
        headers,
        invoice["id"],
        amount="12000.00",
    )

    assert response.status_code == 422

    payments = client.get(
        "/api/v1/payments",
        headers=headers,
    )

    assert payments.status_code == 200
    assert payments.json()["total"] == 0

    updated_invoice = client.get(
        f"/api/v1/invoices/{invoice['id']}",
        headers=headers,
    )

    assert updated_invoice.json()["amount_paid"] == "0.00"
    assert updated_invoice.json()["status"] == "sent"


def test_create_payment_rejects_invalid_amount(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "payment_invalid@example.com",
        "Payment Invalid Agency",
        "payment_invalid_agency@example.com",
    )

    invoice = create_invoice(client, headers)

    response = create_payment(
        client,
        headers,
        invoice["id"],
        amount="0",
    )

    assert response.status_code == 422


def test_create_payment_rejects_draft_invoice(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "payment_draft@example.com",
        "Payment Draft Agency",
        "payment_draft_agency@example.com",
    )

    client_response = client.post(
        "/api/v1/clients",
        headers=headers,
        json={"name": "Draft Invoice Client"},
    )

    assert client_response.status_code == 201

    invoice = client.post(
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
                    "unit_price": "10000.00",
                },
            ],
        },
    )

    assert invoice.status_code == 201

    response = create_payment(
        client,
        headers,
        invoice.json()["id"],
    )

    assert response.status_code == 422


def test_create_payment_rejects_cancelled_invoice(client, test_db, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "payment_cancelled@example.com",
        "Payment Cancelled Agency",
        "payment_cancelled_agency@example.com",
    )

    invoice = create_invoice(client, headers)

    db = test_db()
    try:
        invoice_record = db.scalar(select(Invoice).where(Invoice.id == UUID(invoice["id"])))
        invoice_record.status = "cancelled"
        db.commit()
    finally:
        db.close()

    response = create_payment(
        client,
        headers,
        invoice["id"],
    )

    assert response.status_code == 422


def test_create_payment_rejects_missing_invoice(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "payment_missing@example.com",
        "Payment Missing Agency",
        "payment_missing_agency@example.com",
    )

    response = create_payment(
        client,
        headers,
        "00000000-0000-0000-0000-000000000000",
    )

    assert response.status_code == 404


def test_create_payment_not_accessible_from_another_organization(
    client,
    monkeypatch,
):
    _, _, headers_a = create_owner_organization(
        client,
        monkeypatch,
        "payment_isolation_a@example.com",
        "Payment Agency A",
        "payment_agency_a@example.com",
    )

    invoice = create_invoice(client, headers_a)

    _, _, headers_b = create_owner_organization(
        client,
        monkeypatch,
        "payment_isolation_b@example.com",
        "Payment Agency B",
        "payment_agency_b@example.com",
    )

    response = create_payment(
        client,
        headers_b,
        invoice["id"],
    )

    assert response.status_code == 404


def test_get_payment_success(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "payment_get@example.com",
        "Payment Get Agency",
        "payment_get_agency@example.com",
    )

    invoice = create_invoice(client, headers)

    created = create_payment(
        client,
        headers,
        invoice["id"],
    )

    assert created.status_code == 201

    payment_id = created.json()["id"]

    response = client.get(
        f"/api/v1/payments/{payment_id}",
        headers=headers,
    )

    assert response.status_code == 200, response.text
    assert response.json()["id"] == payment_id
    assert response.json()["invoice_id"] == invoice["id"]
    assert response.json()["amount"] == "4000.00"


def test_get_payment_not_found(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "payment_notfound@example.com",
        "Payment Not Found Agency",
        "payment_notfound_agency@example.com",
    )

    response = client.get(
        "/api/v1/payments/00000000-0000-0000-0000-000000000000",
        headers=headers,
    )

    assert response.status_code == 404


def test_payment_not_accessible_from_another_organization(
    client,
    monkeypatch,
):
    _, _, headers_a = create_owner_organization(
        client,
        monkeypatch,
        "payment_read_a@example.com",
        "Payment Read Agency A",
        "payment_read_a@example.com",
    )

    invoice = create_invoice(client, headers_a)

    payment = create_payment(
        client,
        headers_a,
        invoice["id"],
    )

    assert payment.status_code == 201

    _, _, headers_b = create_owner_organization(
        client,
        monkeypatch,
        "payment_read_b@example.com",
        "Payment Read Agency B",
        "payment_read_b@example.com",
    )

    response = client.get(
        f"/api/v1/payments/{payment.json()['id']}",
        headers=headers_b,
    )

    assert response.status_code == 404


def test_list_payments_with_pagination(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "payment_list@example.com",
        "Payment List Agency",
        "payment_list_agency@example.com",
    )

    invoice = create_invoice(client, headers, amount="10000.00")

    for _ in range(3):
        response = create_payment(
            client,
            headers,
            invoice["id"],
            amount="1000.00",
        )
        assert response.status_code == 201, response.text

    response = client.get(
        "/api/v1/payments?skip=0&limit=2",
        headers=headers,
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["total"] == 3
    assert len(data["items"]) == 2
    assert data["skip"] == 0
    assert data["limit"] == 2

    next_page = client.get(
        "/api/v1/payments?skip=2&limit=2",
        headers=headers,
    )

    assert next_page.status_code == 200
    assert next_page.json()["total"] == 3
    assert len(next_page.json()["items"]) == 1


def test_list_payments_filters_by_invoice(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "payment_invoice_filter@example.com",
        "Payment Invoice Filter Agency",
        "payment_invoice_filter_agency@example.com",
    )

    first_invoice = create_invoice(client, headers)
    second_invoice = create_invoice(client, headers)

    first_payment = create_payment(
        client,
        headers,
        first_invoice["id"],
    )

    second_payment = create_payment(
        client,
        headers,
        second_invoice["id"],
    )

    assert first_payment.status_code == 201
    assert second_payment.status_code == 201

    response = client.get(
        f"/api/v1/payments?invoice_id={first_invoice['id']}",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert response.json()["items"][0]["invoice_id"] == first_invoice["id"]


def test_list_payments_filters_by_method(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "payment_method_filter@example.com",
        "Payment Method Agency",
        "payment_method_agency@example.com",
    )

    invoice = create_invoice(client, headers)

    upi_payment = create_payment(
        client,
        headers,
        invoice["id"],
        amount="1000.00",
        payment_method="upi",
    )

    cash_payment = create_payment(
        client,
        headers,
        invoice["id"],
        amount="1000.00",
        payment_method="cash",
    )

    assert upi_payment.status_code == 201
    assert cash_payment.status_code == 201

    response = client.get(
        "/api/v1/payments?payment_method=upi",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert response.json()["items"][0]["payment_method"] == "upi"


def test_staff_cannot_create_payment(client, test_db, monkeypatch):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "payment_permission_owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Payment Permission Agency",
        "payment_permission_agency@example.com",
    )

    assert organization.status_code == 201

    organization_id = organization.json()["id"]
    owner_org_headers = organization_headers(
        owner_headers,
        organization_id,
    )

    invoice = create_invoice(client, owner_org_headers)

    staff_headers = create_authenticated_user(
        client,
        monkeypatch,
        "payment_permission_staff@example.com",
    )

    db = test_db()
    try:
        staff_user = db.scalar(
            select(User).where(User.email == "payment_permission_staff@example.com")
        )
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

    response = create_payment(
        client,
        staff_org_headers,
        invoice["id"],
    )

    assert response.status_code == 403


def test_staff_can_read_payments(client, test_db, monkeypatch):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "payment_read_owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Payment Read Permission Agency",
        "payment_read_permission_agency@example.com",
    )

    assert organization.status_code == 201

    organization_id = organization.json()["id"]
    owner_org_headers = organization_headers(
        owner_headers,
        organization_id,
    )

    invoice = create_invoice(client, owner_org_headers)

    payment = create_payment(
        client,
        owner_org_headers,
        invoice["id"],
    )

    assert payment.status_code == 201

    staff_headers = create_authenticated_user(
        client,
        monkeypatch,
        "payment_read_staff@example.com",
    )

    db = test_db()
    try:
        staff_user = db.scalar(select(User).where(User.email == "payment_read_staff@example.com"))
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

    detail = client.get(
        f"/api/v1/payments/{payment.json()['id']}",
        headers=staff_org_headers,
    )

    assert detail.status_code == 200

    listing = client.get(
        "/api/v1/payments",
        headers=staff_org_headers,
    )

    assert listing.status_code == 200
    assert listing.json()["total"] == 1
