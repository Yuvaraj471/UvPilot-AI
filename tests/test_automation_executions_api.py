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
from app.services.automation_execution_service import (
    create_automation_execution_log,
)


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


def create_workflow(client, headers, **overrides):
    """Create an automation workflow through the API."""

    data = {
        "name": "Lead Follow-up",
        "description": "Follow up with qualified leads.",
        "trigger_type": "event",
        "trigger_config": {"event": "lead.created"},
        "workflow_config": {"action": "read_business_data"},
    }
    data.update(overrides)

    return client.post(
        "/api/v1/automations",
        json=data,
        headers=headers,
    )


def create_execution(client, headers, workflow_id, **overrides):
    """Create an automation execution through the API."""

    data = {
        "workflow_id": workflow_id,
        "trigger_event_id": "lead-001",
        "input_data": {"lead_id": "lead-001"},
    }
    data.update(overrides)

    return client.post(
        "/api/v1/automations/executions",
        json=data,
        headers=headers,
    )


def test_create_execution_success(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "execution-owner@example.com",
        "Execution Test Organization",
        "execution-org@example.com",
    )

    workflow = create_workflow(client, headers)
    assert workflow.status_code == 201, workflow.text

    response = create_execution(
        client,
        headers,
        workflow.json()["id"],
    )

    assert response.status_code == 201, response.text

    data = response.json()
    assert data["workflow_id"] == workflow.json()["id"]
    assert data["status"] == "pending"
    assert data["input_data"] == {"lead_id": "lead-001"}
    assert data["trigger_event_id"] == "lead-001"


def test_create_execution_rejects_nonexistent_workflow(
    client,
    monkeypatch,
):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "execution-missing@example.com",
        "Missing Workflow Organization",
        "missing-workflow-org@example.com",
    )

    response = create_execution(
        client,
        headers,
        "00000000-0000-0000-0000-000000000001",
    )

    assert response.status_code == 404


def test_create_execution_requires_authentication(client):
    response = client.post(
        "/api/v1/automations/executions",
        json={
            "workflow_id": "00000000-0000-0000-0000-000000000001",
            "input_data": {},
        },
    )

    assert response.status_code == 401


def test_get_execution_success(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "execution-get@example.com",
        "Execution Retrieval Organization",
        "execution-get-org@example.com",
    )

    workflow = create_workflow(client, headers)
    assert workflow.status_code == 201, workflow.text

    execution = create_execution(
        client,
        headers,
        workflow.json()["id"],
    )
    assert execution.status_code == 201, execution.text

    response = client.get(
        f"/api/v1/automations/executions/{execution.json()['id']}",
        headers=headers,
    )

    assert response.status_code == 200, response.text
    assert response.json()["id"] == execution.json()["id"]


def test_get_execution_not_found(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "execution-not-found@example.com",
        "Execution Not Found Organization",
        "execution-not-found-org@example.com",
    )

    response = client.get(
        "/api/v1/automations/executions/" "00000000-0000-0000-0000-000000000001",
        headers=headers,
    )

    assert response.status_code == 404


def test_get_execution_rejects_another_organization(
    client,
    monkeypatch,
):
    _, _, first_headers = create_owner_organization(
        client,
        monkeypatch,
        "execution-first@example.com",
        "First Execution Organization",
        "execution-first-org@example.com",
    )

    workflow = create_workflow(client, first_headers)
    assert workflow.status_code == 201, workflow.text

    execution = create_execution(
        client,
        first_headers,
        workflow.json()["id"],
    )
    assert execution.status_code == 201, execution.text

    _, _, second_headers = create_owner_organization(
        client,
        monkeypatch,
        "execution-second@example.com",
        "Second Execution Organization",
        "execution-second-org@example.com",
    )

    response = client.get(
        f"/api/v1/automations/executions/{execution.json()['id']}",
        headers=second_headers,
    )

    assert response.status_code == 404


def test_list_executions_success(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "execution-list@example.com",
        "Execution List Organization",
        "execution-list-org@example.com",
    )

    workflow = create_workflow(client, headers)
    assert workflow.status_code == 201, workflow.text

    workflow_id = workflow.json()["id"]

    first = create_execution(
        client,
        headers,
        workflow_id,
        trigger_event_id="lead-101",
    )
    second = create_execution(
        client,
        headers,
        workflow_id,
        trigger_event_id="lead-102",
    )

    assert first.status_code == 201, first.text
    assert second.status_code == 201, second.text

    response = client.get(
        "/api/v1/automations/executions",
        headers=headers,
    )

    assert response.status_code == 200, response.text
    assert response.json()["total"] == 2
    assert len(response.json()["items"]) == 2


def test_list_executions_with_pagination(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "execution-pagination@example.com",
        "Execution Pagination Organization",
        "execution-pagination-org@example.com",
    )

    workflow = create_workflow(client, headers)
    assert workflow.status_code == 201, workflow.text

    workflow_id = workflow.json()["id"]

    for index in range(3):
        response = create_execution(
            client,
            headers,
            workflow_id,
            trigger_event_id=f"lead-page-{index}",
        )
        assert response.status_code == 201, response.text

    response = client.get(
        "/api/v1/automations/executions?skip=1&limit=1",
        headers=headers,
    )

    assert response.status_code == 200, response.text
    assert response.json()["total"] == 3
    assert len(response.json()["items"]) == 1
    assert response.json()["skip"] == 1
    assert response.json()["limit"] == 1


def test_list_executions_with_workflow_filter(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "execution-filter@example.com",
        "Execution Filter Organization",
        "execution-filter-org@example.com",
    )

    first_workflow = create_workflow(client, headers)
    second_workflow = create_workflow(
        client,
        headers,
        name="Customer Follow-up",
    )

    assert first_workflow.status_code == 201
    assert second_workflow.status_code == 201

    first_execution = create_execution(
        client,
        headers,
        first_workflow.json()["id"],
        trigger_event_id="lead-filter-1",
    )
    second_execution = create_execution(
        client,
        headers,
        second_workflow.json()["id"],
        trigger_event_id="lead-filter-2",
    )

    assert first_execution.status_code == 201
    assert second_execution.status_code == 201

    response = client.get(
        "/api/v1/automations/executions",
        params={"workflow_id": first_workflow.json()["id"]},
        headers=headers,
    )

    assert response.status_code == 200, response.text
    assert response.json()["total"] == 1
    assert response.json()["items"][0]["workflow_id"] == (first_workflow.json()["id"])


def test_list_execution_logs_success(client, monkeypatch, test_db):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "execution-logs@example.com",
        "Execution Logs Organization",
        "execution-logs-org@example.com",
    )

    workflow = create_workflow(client, headers)
    assert workflow.status_code == 201, workflow.text

    execution = create_execution(
        client,
        headers,
        workflow.json()["id"],
    )
    assert execution.status_code == 201, execution.text

    db = test_db()
    try:
        for index in range(3):
            create_automation_execution_log(
                db=db,
                organization_id=UUID(headers["X-Organization-ID"]),
                execution_id=UUID(execution.json()["id"]),
                step_name=f"step_{index}",
                message=f"Execution log {index}",
            )
    finally:
        db.close()

    response = client.get(
        f"/api/v1/automations/executions/{execution.json()['id']}/logs",
        headers=headers,
    )

    assert response.status_code == 200, response.text
    assert response.json()["total"] == 3
    assert len(response.json()["items"]) == 3


def test_list_execution_logs_with_pagination(
    client,
    monkeypatch,
    test_db,
):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "execution-log-page@example.com",
        "Execution Log Pagination Organization",
        "execution-log-page-org@example.com",
    )

    workflow = create_workflow(client, headers)
    assert workflow.status_code == 201, workflow.text

    execution = create_execution(
        client,
        headers,
        workflow.json()["id"],
    )
    assert execution.status_code == 201, execution.text

    db = test_db()
    try:
        for index in range(3):
            create_automation_execution_log(
                db=db,
                organization_id=UUID(headers["X-Organization-ID"]),
                execution_id=UUID(execution.json()["id"]),
                step_name=f"step_{index}",
                message=f"Execution log {index}",
            )
    finally:
        db.close()

    response = client.get(
        f"/api/v1/automations/executions/{execution.json()['id']}/logs",
        params={"skip": 0, "limit": 2},
        headers=headers,
    )

    assert response.status_code == 200, response.text
    assert response.json()["total"] == 3
    assert len(response.json()["items"]) == 2
    assert response.json()["skip"] == 0
    assert response.json()["limit"] == 2


def test_list_execution_logs_not_found(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "execution-log-missing@example.com",
        "Missing Execution Logs Organization",
        "execution-log-missing-org@example.com",
    )

    response = client.get(
        "/api/v1/automations/executions/" "00000000-0000-0000-0000-000000000001/logs",
        headers=headers,
    )

    assert response.status_code == 404


def test_staff_can_read_executions_but_cannot_create(
    client,
    monkeypatch,
    test_db,
):
    owner_headers, organization, owner_org_headers = create_owner_organization(
        client,
        monkeypatch,
        "execution-role-owner@example.com",
        "Execution Role Organization",
        "execution-role-org@example.com",
    )

    workflow = create_workflow(client, owner_org_headers)
    assert workflow.status_code == 201, workflow.text

    execution = create_execution(
        client,
        owner_org_headers,
        workflow.json()["id"],
    )
    assert execution.status_code == 201, execution.text

    staff_headers = create_authenticated_user(
        client,
        monkeypatch,
        "execution-role-staff@example.com",
    )

    add_organization_member(
        test_db,
        organization.json()["id"],
        UUID(
            client.get(
                "/api/v1/auth/me",
                headers=staff_headers,
            ).json()["id"]
        ),
        "staff",
    )

    staff_org_headers = organization_headers(
        staff_headers,
        organization.json()["id"],
    )

    read_response = client.get(
        f"/api/v1/automations/executions/{execution.json()['id']}",
        headers=staff_org_headers,
    )

    assert read_response.status_code == 200, read_response.text

    create_response = create_execution(
        client,
        staff_org_headers,
        workflow.json()["id"],
        trigger_event_id="staff-created-event",
    )

    assert create_response.status_code == 403


def test_manager_can_approve_execution(client, monkeypatch, test_db):
    _, organization, owner_headers = create_owner_organization(
        client,
        monkeypatch,
        "approval-owner@example.com",
        "Approval Organization",
        "approval-org@example.com",
    )

    workflow = create_workflow(
        client,
        owner_headers,
        workflow_config={
            "action": "send_notification",
            "recipient_type": "organization",
            "subject": "Approval notification",
            "message": "Please review this automation execution.",
        },
    )
    assert workflow.status_code == 201, workflow.text

    execution = create_execution(
        client,
        owner_headers,
        workflow.json()["id"],
    )
    assert execution.status_code == 201, execution.text
    assert execution.json()["status"] == "awaiting_approval"

    manager_headers = create_authenticated_user(
        client,
        monkeypatch,
        "approval-manager@example.com",
    )

    manager_id = UUID(
        client.get(
            "/api/v1/auth/me",
            headers=manager_headers,
        ).json()["id"]
    )

    add_organization_member(
        test_db,
        organization.json()["id"],
        manager_id,
        "manager",
    )

    manager_org_headers = organization_headers(
        manager_headers,
        organization.json()["id"],
    )

    response = client.post(
        f"/api/v1/automations/executions/{execution.json()['id']}/approve",
        headers=manager_org_headers,
    )

    assert response.status_code == 200, response.text
    assert response.json()["status"] == "pending"
    assert response.json()["approved_by"] == str(manager_id)
    assert response.json()["approved_at"] is not None


def test_requester_cannot_approve_own_execution(client, monkeypatch):
    _, _, headers = create_owner_organization(
        client,
        monkeypatch,
        "self-approval@example.com",
        "Self Approval Organization",
        "self-approval-org@example.com",
    )

    workflow = create_workflow(
        client,
        headers,
        workflow_config={
            "action": "send_notification",
            "recipient_type": "organization",
            "subject": "Approval notification",
            "message": "Please review this automation execution.",
        },
    )
    assert workflow.status_code == 201, workflow.text

    execution = create_execution(
        client,
        headers,
        workflow.json()["id"],
    )
    assert execution.status_code == 201, execution.text

    response = client.post(
        f"/api/v1/automations/executions/{execution.json()['id']}/approve",
        headers=headers,
    )

    assert response.status_code == 403


def test_staff_cannot_approve_execution(client, monkeypatch, test_db):
    _, organization, owner_headers = create_owner_organization(
        client,
        monkeypatch,
        "staff-approval-owner@example.com",
        "Staff Approval Organization",
        "staff-approval-org@example.com",
    )

    workflow = create_workflow(
        client,
        owner_headers,
        workflow_config={
            "action": "send_notification",
            "recipient_type": "organization",
            "subject": "Approval notification",
            "message": "Please review this automation execution.",
        },
    )
    assert workflow.status_code == 201, workflow.text

    execution = create_execution(
        client,
        owner_headers,
        workflow.json()["id"],
    )
    assert execution.status_code == 201, execution.text

    staff_headers = create_authenticated_user(
        client,
        monkeypatch,
        "staff-approval@example.com",
    )

    staff_id = UUID(
        client.get(
            "/api/v1/auth/me",
            headers=staff_headers,
        ).json()["id"]
    )

    add_organization_member(
        test_db,
        organization.json()["id"],
        staff_id,
        "staff",
    )

    staff_org_headers = organization_headers(
        staff_headers,
        organization.json()["id"],
    )

    response = client.post(
        f"/api/v1/automations/executions/{execution.json()['id']}/approve",
        headers=staff_org_headers,
    )

    assert response.status_code == 403


def test_staff_cannot_reject_execution(client, monkeypatch, test_db):
    _, organization, owner_headers = create_owner_organization(
        client,
        monkeypatch,
        "staff-rejection-owner@example.com",
        "Staff Rejection Organization",
        "staff-rejection-org@example.com",
    )

    workflow = create_workflow(
        client,
        owner_headers,
        workflow_config={
            "action": "send_notification",
            "recipient_type": "organization",
            "subject": "Approval notification",
            "message": "Please review this automation execution.",
        },
    )
    assert workflow.status_code == 201, workflow.text

    execution = create_execution(
        client,
        owner_headers,
        workflow.json()["id"],
    )
    assert execution.status_code == 201, execution.text
    execution_id = execution.json()["id"]

    staff_headers = create_authenticated_user(
        client,
        monkeypatch,
        "staff-rejection@example.com",
    )

    staff_id = UUID(
        client.get(
            "/api/v1/auth/me",
            headers=staff_headers,
        ).json()["id"]
    )

    add_organization_member(
        test_db,
        organization.json()["id"],
        staff_id,
        "staff",
    )

    staff_org_headers = organization_headers(
        staff_headers,
        organization.json()["id"],
    )

    response = client.post(
        f"/api/v1/automations/executions/{execution_id}/reject",
        json={"reason": "Attempting rejection without required role permissions."},
        headers=staff_org_headers,
    )

    assert response.status_code == 403

    owner_org_headers = organization_headers(
        owner_headers,
        organization.json()["id"],
    )

    refreshed = client.get(
        f"/api/v1/automations/executions/{execution_id}",
        headers=owner_org_headers,
    )
    assert refreshed.status_code == 200, refreshed.text
    assert refreshed.json()["status"] == "awaiting_approval"
    assert refreshed.json()["completed_at"] is None
    assert refreshed.json()["approved_by"] is None
    assert refreshed.json()["approved_at"] is None

    logs = client.get(
        f"/api/v1/automations/executions/{execution_id}/logs",
        headers=owner_org_headers,
    )
    assert logs.status_code == 200, logs.text
    assert not any(log["step_name"] == "rejection" for log in logs.json()["items"])


def test_manager_can_reject_execution(client, monkeypatch, test_db):
    _, organization, owner_headers = create_owner_organization(
        client,
        monkeypatch,
        "rejection-owner@example.com",
        "Rejection Organization",
        "rejection-org@example.com",
    )

    workflow = create_workflow(
        client,
        owner_headers,
        workflow_config={
            "action": "send_notification",
            "recipient_type": "organization",
            "subject": "Approval notification",
            "message": "Please review this automation execution.",
        },
    )
    assert workflow.status_code == 201, workflow.text

    execution = create_execution(
        client,
        owner_headers,
        workflow.json()["id"],
    )
    assert execution.status_code == 201, execution.text

    manager_headers = create_authenticated_user(
        client,
        monkeypatch,
        "rejection-manager@example.com",
    )

    manager_id = UUID(
        client.get(
            "/api/v1/auth/me",
            headers=manager_headers,
        ).json()["id"]
    )

    add_organization_member(
        test_db,
        organization.json()["id"],
        manager_id,
        "manager",
    )

    manager_org_headers = organization_headers(
        manager_headers,
        organization.json()["id"],
    )

    response = client.post(
        f"/api/v1/automations/executions/{execution.json()['id']}/reject",
        json={"reason": "Notification content needs further review."},
        headers=manager_org_headers,
    )

    assert response.status_code == 200, response.text
    assert response.json()["status"] == "cancelled"


def test_approved_execution_cannot_be_approved_again(
    client,
    monkeypatch,
    test_db,
):
    _, organization, owner_headers = create_owner_organization(
        client,
        monkeypatch,
        "duplicate-approval-owner@example.com",
        "Duplicate Approval Organization",
        "duplicate-approval-org@example.com",
    )

    workflow = create_workflow(
        client,
        owner_headers,
        workflow_config={
            "action": "send_notification",
            "recipient_type": "organization",
            "subject": "Approval notification",
            "message": "Please review this automation execution.",
        },
    )
    assert workflow.status_code == 201, workflow.text

    execution = create_execution(
        client,
        owner_headers,
        workflow.json()["id"],
    )
    assert execution.status_code == 201, execution.text

    manager_headers = create_authenticated_user(
        client,
        monkeypatch,
        "duplicate-approval-manager@example.com",
    )

    manager_id = UUID(
        client.get(
            "/api/v1/auth/me",
            headers=manager_headers,
        ).json()["id"]
    )

    add_organization_member(
        test_db,
        organization.json()["id"],
        manager_id,
        "manager",
    )

    manager_org_headers = organization_headers(
        manager_headers,
        organization.json()["id"],
    )

    endpoint = f"/api/v1/automations/executions/{execution.json()['id']}/approve"

    first_response = client.post(
        endpoint,
        headers=manager_org_headers,
    )

    assert first_response.status_code == 200, first_response.text

    second_response = client.post(
        endpoint,
        headers=manager_org_headers,
    )

    assert second_response.status_code == 409
