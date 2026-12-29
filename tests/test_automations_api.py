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


VALID_NOTIFICATION_CONFIG = {
    "action": "send_notification",
    "recipient_type": "organization",
    "subject": "Lead follow-up",
    "message": "Follow up with qualified leads.",
}


def create_workflow(client, headers, **overrides):
    """Create an automation workflow through the API."""

    data = {
        "name": "Lead Follow-up",
        "description": "Follow up with qualified leads.",
        "trigger_type": "event",
        "trigger_config": {"event": "lead.created"},
        "workflow_config": VALID_NOTIFICATION_CONFIG.copy(),
    }

    data.update(overrides)

    if data["trigger_type"] == "scheduled" and "trigger_config" not in overrides:
        data["trigger_config"] = {
            "frequency": "daily",
            "timezone": "Asia/Kolkata",
            "time": "09:00",
        }

    return client.post(
        "/api/v1/automations",
        json=data,
        headers=headers,
    )


def test_create_automation_success(client, monkeypatch):
    _, organization, headers = create_owner_organization(
        client,
        monkeypatch,
        "automation_create@example.com",
        "Automation Create Agency",
        "automation_create_agency@example.com",
    )

    response = create_workflow(client, headers)

    assert response.status_code == 201, response.text

    data = response.json()

    assert data["name"] == "Lead Follow-up"
    assert data["trigger_type"] == "event"
    assert data["trigger_config"] == {"event": "lead.created"}
    assert data["workflow_config"] == VALID_NOTIFICATION_CONFIG
    assert data["is_active"] is True
    assert data["organization_id"] == organization.json()["id"]


def test_create_automation_uses_default_values(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "automation_default@example.com",
        "Automation Default Agency",
        "automation_default_agency@example.com",
    )

    response = create_workflow(
        client,
        headers,
        name="Manual Workflow",
        description=None,
        trigger_type="manual",
        trigger_config={},
        workflow_config={"action": "read_business_data"},
    )

    assert response.status_code == 201, response.text

    data = response.json()

    assert data["trigger_type"] == "manual"
    assert data["trigger_config"] == {}
    assert data["workflow_config"] == {"action": "read_business_data"}
    assert data["description"] is None


@pytest.mark.parametrize(
    "invalid_config",
    [
        {},
        {"action": ""},
        {"action": "   "},
        {"action": "unsupported_action"},
        {"steps": [{"action": "notify"}]},
    ],
)
def test_create_automation_rejects_invalid_workflow_action(
    client,
    monkeypatch,
    invalid_config,
):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "automation_bad_action@example.com",
        "Automation Bad Action Agency",
        "automation_bad_action@example.com",
    )

    response = create_workflow(
        client,
        headers,
        workflow_config=invalid_config,
    )

    assert response.status_code == 422, response.text


def test_update_automation_validates_workflow_action(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "automation_update_action@example.com",
        "Automation Update Action Agency",
        "automation_update_action@example.com",
    )

    created = create_workflow(client, headers)
    assert created.status_code == 201, created.text
    workflow_id = created.json()["id"]

    valid_update = client.patch(
        f"/api/v1/automations/{workflow_id}",
        headers=headers,
        json={"workflow_config": {"action": "read_business_data"}},
    )
    assert valid_update.status_code == 200, valid_update.text
    assert valid_update.json()["workflow_config"] == {"action": "read_business_data"}

    for invalid_config in ({}, {"action": ""}, {"action": "   "}, {"action": "unknown"}):
        bad_update = client.patch(
            f"/api/v1/automations/{workflow_id}",
            headers=headers,
            json={"workflow_config": invalid_config},
        )
        assert bad_update.status_code == 422, bad_update.text

    fetched = client.get(f"/api/v1/automations/{workflow_id}", headers=headers)
    assert fetched.status_code == 200
    assert fetched.json()["workflow_config"] == {"action": "read_business_data"}


def test_create_automation_normalizes_name_and_description(
    client,
    monkeypatch,
):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "automation_normalize@example.com",
        "Automation Normalize Agency",
        "automation_normalize_agency@example.com",
    )

    response = create_workflow(
        client,
        headers,
        name="  New Workflow  ",
        description="  Workflow description  ",
    )

    assert response.status_code == 201, response.text
    assert response.json()["name"] == "New Workflow"
    assert response.json()["description"] == "Workflow description"


@pytest.mark.parametrize(
    "payload",
    [
        {"name": "A"},
        {"name": "  "},
        {"name": "Valid Name", "trigger_type": "invalid"},
    ],
)
def test_create_automation_rejects_invalid_data(
    client,
    monkeypatch,
    payload,
):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "automation_invalid@example.com",
        "Automation Invalid Agency",
        "automation_invalid_agency@example.com",
    )

    response = create_workflow(client, headers, **payload)

    assert response.status_code == 422


def test_create_automation_requires_authentication(client):
    response = client.post(
        "/api/v1/automations",
        json={"name": "Unauthenticated Workflow"},
    )

    assert response.status_code == 401


def test_get_automation_success(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "automation_get@example.com",
        "Automation Get Agency",
        "automation_get_agency@example.com",
    )

    created = create_workflow(client, headers)
    assert created.status_code == 201

    workflow_id = created.json()["id"]

    response = client.get(
        f"/api/v1/automations/{workflow_id}",
        headers=headers,
    )

    assert response.status_code == 200, response.text
    assert response.json()["id"] == workflow_id
    assert response.json()["name"] == "Lead Follow-up"


def test_get_automation_not_found(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "automation_notfound@example.com",
        "Automation Not Found Agency",
        "automation_notfound_agency@example.com",
    )

    response = client.get(
        "/api/v1/automations/00000000-0000-0000-0000-000000000000",
        headers=headers,
    )

    assert response.status_code == 404


def test_automation_not_accessible_from_another_organization(
    client,
    monkeypatch,
):
    _, _, headers_a = create_owner_organization(
        client,
        monkeypatch,
        "automation_isolation_a@example.com",
        "Automation Agency A",
        "automation_agency_a@example.com",
    )

    workflow = create_workflow(client, headers_a)
    assert workflow.status_code == 201

    _, _, headers_b = create_owner_organization(
        client,
        monkeypatch,
        "automation_isolation_b@example.com",
        "Automation Agency B",
        "automation_agency_b@example.com",
    )

    response = client.get(
        f"/api/v1/automations/{workflow.json()['id']}",
        headers=headers_b,
    )

    assert response.status_code == 404


def test_list_automations_with_pagination(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "automation_list@example.com",
        "Automation List Agency",
        "automation_list_agency@example.com",
    )

    for index in range(3):
        response = create_workflow(
            client,
            headers,
            name=f"Workflow {index}",
        )
        assert response.status_code == 201, response.text

    response = client.get(
        "/api/v1/automations?skip=0&limit=2",
        headers=headers,
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["total"] == 3
    assert len(data["items"]) == 2
    assert data["skip"] == 0
    assert data["limit"] == 2

    next_page = client.get(
        "/api/v1/automations?skip=2&limit=2",
        headers=headers,
    )

    assert next_page.status_code == 200
    assert next_page.json()["total"] == 3
    assert len(next_page.json()["items"]) == 1


def test_list_automations_filters_by_search(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "automation_search@example.com",
        "Automation Search Agency",
        "automation_search_agency@example.com",
    )

    create_workflow(client, headers, name="Lead Follow-up")
    create_workflow(client, headers, name="Invoice Reminder")

    response = client.get(
        "/api/v1/automations?search=Lead",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert response.json()["items"][0]["name"] == "Lead Follow-up"


def test_list_automations_filters_by_trigger_type(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "automation_trigger@example.com",
        "Automation Trigger Agency",
        "automation_trigger_agency@example.com",
    )

    create_workflow(client, headers, name="Event Workflow", trigger_type="event")
    create_workflow(
        client,
        headers,
        name="Scheduled Workflow",
        trigger_type="scheduled",
    )

    response = client.get(
        "/api/v1/automations?trigger_type=scheduled",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert response.json()["items"][0]["trigger_type"] == "scheduled"


def test_list_automations_filters_by_active_status(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "automation_active_filter@example.com",
        "Automation Active Filter Agency",
        "automation_active_filter_agency@example.com",
    )

    created = create_workflow(client, headers)
    assert created.status_code == 201

    workflow_id = created.json()["id"]

    deactivated = client.post(
        f"/api/v1/automations/{workflow_id}/deactivate",
        headers=headers,
    )
    assert deactivated.status_code == 200

    response = client.get(
        "/api/v1/automations?is_active=false",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert response.json()["items"][0]["is_active"] is False


def test_update_automation_success(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "automation_update@example.com",
        "Automation Update Agency",
        "automation_update_agency@example.com",
    )

    created = create_workflow(client, headers)
    assert created.status_code == 201

    workflow_id = created.json()["id"]

    response = client.patch(
        f"/api/v1/automations/{workflow_id}",
        headers=headers,
        json={
            "name": "Updated Workflow",
            "description": "Updated description",
        },
    )

    assert response.status_code == 200, response.text
    assert response.json()["name"] == "Updated Workflow"
    assert response.json()["description"] == "Updated description"


def test_update_automation_rejects_null_name(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "automation_null@example.com",
        "Automation Null Agency",
        "automation_null_agency@example.com",
    )

    created = create_workflow(client, headers)
    assert created.status_code == 201

    response = client.patch(
        f"/api/v1/automations/{created.json()['id']}",
        headers=headers,
        json={"name": None},
    )

    assert response.status_code == 422


def test_update_automation_not_found(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "automation_update_missing@example.com",
        "Automation Update Missing Agency",
        "automation_update_missing_agency@example.com",
    )

    response = client.patch(
        "/api/v1/automations/00000000-0000-0000-0000-000000000000",
        headers=headers,
        json={"name": "Updated Workflow"},
    )

    assert response.status_code == 404


def test_activate_automation(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "automation_activate@example.com",
        "Automation Activate Agency",
        "automation_activate_agency@example.com",
    )

    created = create_workflow(client, headers)
    assert created.status_code == 201

    workflow_id = created.json()["id"]

    deactivated = client.post(
        f"/api/v1/automations/{workflow_id}/deactivate",
        headers=headers,
    )
    assert deactivated.status_code == 200
    assert deactivated.json()["is_active"] is False

    activated = client.post(
        f"/api/v1/automations/{workflow_id}/activate",
        headers=headers,
    )

    assert activated.status_code == 200, activated.text
    assert activated.json()["is_active"] is True


def test_deactivate_automation_not_found(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "automation_deactivate_missing@example.com",
        "Automation Deactivate Missing Agency",
        "automation_deactivate_missing_agency@example.com",
    )

    response = client.post(
        "/api/v1/automations/00000000-0000-0000-0000-000000000000/deactivate",
        headers=headers,
    )

    assert response.status_code == 404


def test_staff_cannot_create_automation(client, test_db, monkeypatch):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "automation_permission_owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Automation Permission Agency",
        "automation_permission_agency@example.com",
    )

    assert organization.status_code == 201

    organization_id = organization.json()["id"]

    staff_headers = create_authenticated_user(
        client,
        monkeypatch,
        "automation_permission_staff@example.com",
    )

    db = test_db()
    try:
        staff_user = db.scalar(
            select(User).where(User.email == "automation_permission_staff@example.com")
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

    response = create_workflow(client, staff_org_headers)

    assert response.status_code == 403


def test_staff_can_read_automations(client, test_db, monkeypatch):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "automation_read_owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Automation Read Agency",
        "automation_read_agency@example.com",
    )

    assert organization.status_code == 201

    organization_id = organization.json()["id"]
    owner_org_headers = organization_headers(
        owner_headers,
        organization_id,
    )

    workflow = create_workflow(client, owner_org_headers)
    assert workflow.status_code == 201

    staff_headers = create_authenticated_user(
        client,
        monkeypatch,
        "automation_read_staff@example.com",
    )

    db = test_db()
    try:
        staff_user = db.scalar(
            select(User).where(User.email == "automation_read_staff@example.com")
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

    detail = client.get(
        f"/api/v1/automations/{workflow.json()['id']}",
        headers=staff_org_headers,
    )

    assert detail.status_code == 200

    listing = client.get(
        "/api/v1/automations",
        headers=staff_org_headers,
    )

    assert listing.status_code == 200
    assert listing.json()["total"] == 1


def test_staff_cannot_update_automation(client, test_db, monkeypatch):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "automation_update_owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Automation Update Permission Agency",
        "automation_update_permission_agency@example.com",
    )

    assert organization.status_code == 201

    organization_id = organization.json()["id"]
    owner_org_headers = organization_headers(
        owner_headers,
        organization_id,
    )

    workflow = create_workflow(client, owner_org_headers)
    assert workflow.status_code == 201

    staff_headers = create_authenticated_user(
        client,
        monkeypatch,
        "automation_update_staff@example.com",
    )

    db = test_db()
    try:
        staff_user = db.scalar(
            select(User).where(User.email == "automation_update_staff@example.com")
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

    response = client.patch(
        f"/api/v1/automations/{workflow.json()['id']}",
        headers=staff_org_headers,
        json={"name": "Unauthorized Update"},
    )

    assert response.status_code == 403
