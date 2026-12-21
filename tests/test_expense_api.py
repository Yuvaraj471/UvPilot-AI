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


def create_expense(
    client,
    headers,
    title="Office Supplies",
    category="operations",
    amount="1250.00",
):
    """Create an expense through the API."""

    return client.post(
        "/api/v1/expenses",
        headers=headers,
        json={
            "title": title,
            "description": "Business operating expense",
            "category": category,
            "amount": amount,
            "currency": "INR",
            "expense_date": "2026-12-21",
        },
    )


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


def test_create_expense_success(client, monkeypatch):
    _, organization, headers = create_owner_organization(
        client,
        monkeypatch,
        "expense_owner@example.com",
        "Expense Test Agency",
        "expense_agency@example.com",
    )

    response = create_expense(client, headers)

    assert response.status_code == 201, response.text

    data = response.json()

    assert data["organization_id"] == organization.json()["id"]
    assert data["title"] == "Office Supplies"
    assert data["description"] == "Business operating expense"
    assert data["category"] == "operations"
    assert data["amount"] == "1250.00"
    assert data["currency"] == "INR"
    assert data["expense_date"] == "2026-12-21"
    assert data["status"] == "recorded"


def test_create_expense_rejects_invalid_amount(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "expense_amount@example.com",
        "Expense Amount Agency",
        "expense_amount_agency@example.com",
    )

    response = client.post(
        "/api/v1/expenses",
        headers=headers,
        json={
            "title": "Invalid Expense",
            "category": "operations",
            "amount": "0",
            "expense_date": "2026-12-21",
        },
    )

    assert response.status_code == 422


def test_get_expense_success(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "expense_get@example.com",
        "Expense Get Agency",
        "expense_get_agency@example.com",
    )

    created = create_expense(client, headers)
    assert created.status_code == 201, created.text

    expense_id = created.json()["id"]

    response = client.get(
        f"/api/v1/expenses/{expense_id}",
        headers=headers,
    )

    assert response.status_code == 200, response.text
    assert response.json()["id"] == expense_id
    assert response.json()["amount"] == "1250.00"


def test_get_expense_not_found(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "expense_missing@example.com",
        "Expense Missing Agency",
        "expense_missing_agency@example.com",
    )

    response = client.get(
        "/api/v1/expenses/00000000-0000-0000-0000-000000000000",
        headers=headers,
    )

    assert response.status_code == 404


def test_expense_not_accessible_from_another_organization(
    client,
    monkeypatch,
):
    _, organization_a, headers_a = create_owner_organization(
        client,
        monkeypatch,
        "expense_isolation_a@example.com",
        "Expense Agency A",
        "expense_agency_a@example.com",
    )

    expense = create_expense(client, headers_a)
    assert expense.status_code == 201, expense.text

    _, organization_b, headers_b = create_owner_organization(
        client,
        monkeypatch,
        "expense_isolation_b@example.com",
        "Expense Agency B",
        "expense_agency_b@example.com",
    )

    assert organization_a.json()["id"] != organization_b.json()["id"]

    response = client.get(
        f"/api/v1/expenses/{expense.json()['id']}",
        headers=headers_b,
    )

    assert response.status_code == 404


def test_list_expenses_with_pagination(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "expense_list@example.com",
        "Expense List Agency",
        "expense_list_agency@example.com",
    )

    for index in range(3):
        response = create_expense(
            client,
            headers,
            title=f"Expense {index}",
        )
        assert response.status_code == 201, response.text

    response = client.get(
        "/api/v1/expenses?skip=0&limit=2",
        headers=headers,
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["total"] == 3
    assert len(data["items"]) == 2
    assert data["skip"] == 0
    assert data["limit"] == 2

    next_page = client.get(
        "/api/v1/expenses?skip=2&limit=2",
        headers=headers,
    )

    assert next_page.status_code == 200
    assert next_page.json()["total"] == 3
    assert len(next_page.json()["items"]) == 1


def test_list_expenses_filters_by_category(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "expense_category@example.com",
        "Expense Category Agency",
        "expense_category_agency@example.com",
    )

    first = create_expense(
        client,
        headers,
        "Office Supplies",
        "operations",
    )

    second = create_expense(
        client,
        headers,
        "Marketing Campaign",
        "marketing",
    )

    assert first.status_code == 201
    assert second.status_code == 201

    response = client.get(
        "/api/v1/expenses?category=marketing",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert response.json()["items"][0]["category"] == "marketing"


def test_list_expenses_filters_by_status(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "expense_status@example.com",
        "Expense Status Agency",
        "expense_status_agency@example.com",
    )

    created = create_expense(client, headers)
    assert created.status_code == 201

    voided = client.post(
        f"/api/v1/expenses/{created.json()['id']}/void",
        headers=headers,
    )

    assert voided.status_code == 200

    recorded = create_expense(
        client,
        headers,
        title="Another Expense",
    )

    assert recorded.status_code == 201

    response = client.get(
        "/api/v1/expenses?status=voided",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert response.json()["items"][0]["status"] == "voided"


def test_list_expenses_search_by_title(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "expense_search@example.com",
        "Expense Search Agency",
        "expense_search_agency@example.com",
    )

    created = create_expense(
        client,
        headers,
        title="Internet Subscription",
    )

    assert created.status_code == 201

    response = client.get(
        "/api/v1/expenses?search=Internet",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert response.json()["items"][0]["title"] == "Internet Subscription"


def test_update_expense_success(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "expense_update@example.com",
        "Expense Update Agency",
        "expense_update_agency@example.com",
    )

    created = create_expense(client, headers)
    assert created.status_code == 201

    response = client.put(
        f"/api/v1/expenses/{created.json()['id']}",
        headers=headers,
        json={
            "title": "Updated Office Supplies",
            "amount": "1750.00",
            "description": "Updated expense details",
        },
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["title"] == "Updated Office Supplies"
    assert data["amount"] == "1750.00"
    assert data["description"] == "Updated expense details"
    assert data["status"] == "recorded"


def test_update_expense_rejects_empty_payload(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "expense_empty_update@example.com",
        "Expense Empty Update Agency",
        "expense_empty_update_agency@example.com",
    )

    created = create_expense(client, headers)
    assert created.status_code == 201

    response = client.put(
        f"/api/v1/expenses/{created.json()['id']}",
        headers=headers,
        json={},
    )

    assert response.status_code == 422


def test_update_expense_not_accessible_from_another_organization(
    client,
    monkeypatch,
):
    _, _, headers_a = create_owner_organization(
        client,
        monkeypatch,
        "expense_update_a@example.com",
        "Expense Update Agency A",
        "expense_update_a@example.com",
    )

    created = create_expense(client, headers_a)
    assert created.status_code == 201

    _, _, headers_b = create_owner_organization(
        client,
        monkeypatch,
        "expense_update_b@example.com",
        "Expense Update Agency B",
        "expense_update_b@example.com",
    )

    response = client.put(
        f"/api/v1/expenses/{created.json()['id']}",
        headers=headers_b,
        json={"title": "Unauthorized Change"},
    )

    assert response.status_code == 404


def test_void_expense_success(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "expense_void@example.com",
        "Expense Void Agency",
        "expense_void_agency@example.com",
    )

    created = create_expense(client, headers)
    assert created.status_code == 201

    response = client.post(
        f"/api/v1/expenses/{created.json()['id']}/void",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["status"] == "voided"


def test_void_expense_cannot_be_repeated(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "expense_repeat_void@example.com",
        "Expense Repeat Void Agency",
        "expense_repeat_void_agency@example.com",
    )

    created = create_expense(client, headers)
    assert created.status_code == 201

    expense_id = created.json()["id"]

    first = client.post(
        f"/api/v1/expenses/{expense_id}/void",
        headers=headers,
    )

    assert first.status_code == 200

    second = client.post(
        f"/api/v1/expenses/{expense_id}/void",
        headers=headers,
    )

    assert second.status_code == 422


def test_staff_cannot_create_expense(client, test_db, monkeypatch):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "expense_permission_owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Expense Permission Agency",
        "expense_permission_agency@example.com",
    )

    assert organization.status_code == 201

    organization_id = organization.json()["id"]

    staff_headers = create_authenticated_user(
        client,
        monkeypatch,
        "expense_permission_staff@example.com",
    )

    db = test_db()
    try:
        staff_user = db.scalar(
            select(User).where(User.email == "expense_permission_staff@example.com")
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

    response = create_expense(
        client,
        staff_org_headers,
    )

    assert response.status_code == 403


def test_staff_can_read_expenses(client, test_db, monkeypatch):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "expense_read_owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Expense Read Agency",
        "expense_read_agency@example.com",
    )

    assert organization.status_code == 201

    organization_id = organization.json()["id"]
    owner_org_headers = organization_headers(
        owner_headers,
        organization_id,
    )

    expense = create_expense(client, owner_org_headers)
    assert expense.status_code == 201

    staff_headers = create_authenticated_user(
        client,
        monkeypatch,
        "expense_read_staff@example.com",
    )

    db = test_db()
    try:
        staff_user = db.scalar(select(User).where(User.email == "expense_read_staff@example.com"))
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
        f"/api/v1/expenses/{expense.json()['id']}",
        headers=staff_org_headers,
    )

    assert detail.status_code == 200

    listing = client.get(
        "/api/v1/expenses",
        headers=staff_org_headers,
    )

    assert listing.status_code == 200
    assert listing.json()["total"] == 1


def test_staff_cannot_update_expense(client, test_db, monkeypatch):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "expense_update_permission_owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Expense Update Permission Agency",
        "expense_update_permission_agency@example.com",
    )

    assert organization.status_code == 201

    organization_id = organization.json()["id"]
    owner_org_headers = organization_headers(
        owner_headers,
        organization_id,
    )

    expense = create_expense(client, owner_org_headers)
    assert expense.status_code == 201

    staff_headers = create_authenticated_user(
        client,
        monkeypatch,
        "expense_update_permission_staff@example.com",
    )

    db = test_db()
    try:
        staff_user = db.scalar(
            select(User).where(User.email == "expense_update_permission_staff@example.com")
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

    response = client.put(
        f"/api/v1/expenses/{expense.json()['id']}",
        headers=staff_org_headers,
        json={"title": "Unauthorized Update"},
    )

    assert response.status_code == 403
