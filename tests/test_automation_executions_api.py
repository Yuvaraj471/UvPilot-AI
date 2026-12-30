from datetime import UTC, datetime, timedelta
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
from app.models.automation_execution import AutomationExecution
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


def test_execution_response_exposes_retry_and_update_metadata_without_lock_fields(
    client,
    monkeypatch,
    test_db,
):
    _, organization, owner_headers = create_owner_organization(
        client,
        monkeypatch,
        "observability-owner@example.com",
        "Observability Organization",
        "observability-org@example.com",
    )

    workflow = create_workflow(client, owner_headers)
    assert workflow.status_code == 201, workflow.text

    created_response = create_execution(client, owner_headers, workflow.json()["id"])
    assert created_response.status_code == 201, created_response.text
    created_data = created_response.json()
    execution_id = UUID(created_data["id"])

    assert created_data["attempt_count"] == 0
    assert created_data["max_attempts"] == 3
    assert created_data["next_retry_at"] is None
    assert datetime.fromisoformat(created_data["updated_at"]) is not None
    assert "locked_by" not in created_data
    assert "locked_at" not in created_data

    scheduled_retry = datetime(2026, 12, 29, 14, 30, 0, tzinfo=UTC)
    lock_time = scheduled_retry - timedelta(minutes=1)
    updated_time = scheduled_retry - timedelta(seconds=30)

    db = test_db()
    try:
        execution = db.get(AutomationExecution, execution_id)
        assert execution is not None
        execution.attempt_count = 1
        execution.max_attempts = 5
        execution.next_retry_at = scheduled_retry
        execution.locked_by = "runner-internal-worker-token"
        execution.locked_at = lock_time
        execution.updated_at = updated_time
        db.commit()
    finally:
        db.close()

    detail_response = client.get(
        f"/api/v1/automations/executions/{execution_id}",
        headers=owner_headers,
    )
    assert detail_response.status_code == 200, detail_response.text
    detail_data = detail_response.json()

    list_response = client.get(
        "/api/v1/automations/executions",
        headers=owner_headers,
    )
    assert list_response.status_code == 200, list_response.text
    list_items = list_response.json()["items"]
    assert len(list_items) == 1
    list_data = list_items[0]

    for payload in (detail_data, list_data):
        assert payload["attempt_count"] == 1
        assert payload["max_attempts"] == 5
        parsed_retry = datetime.fromisoformat(payload["next_retry_at"])
        if parsed_retry.tzinfo is None:
            parsed_retry = parsed_retry.replace(tzinfo=UTC)
        assert parsed_retry == scheduled_retry
        parsed_updated = datetime.fromisoformat(payload["updated_at"])
        if parsed_updated.tzinfo is None:
            parsed_updated = parsed_updated.replace(tzinfo=UTC)
        assert parsed_updated == updated_time
        assert "locked_by" not in payload
        assert "locked_at" not in payload
        assert "runner-internal-worker-token" not in str(payload)


def test_approve_and_reject_responses_include_observability_metadata(
    client,
    monkeypatch,
    test_db,
):
    _, organization, owner_headers = create_owner_organization(
        client,
        monkeypatch,
        "approval-obs-owner@example.com",
        "Approval Observability Org",
        "approval-obs-org@example.com",
    )

    workflow = create_workflow(
        client,
        owner_headers,
        workflow_config={
            "action": "send_notification",
            "recipient_type": "organization",
            "subject": "Observability check",
            "message": "Verify approval and rejection metadata.",
        },
    )
    assert workflow.status_code == 201, workflow.text

    exec_a = create_execution(
        client,
        owner_headers,
        workflow.json()["id"],
        trigger_event_id="obs-approve",
    )
    exec_b = create_execution(
        client,
        owner_headers,
        workflow.json()["id"],
        trigger_event_id="obs-reject",
    )
    assert exec_a.status_code == 201 and exec_b.status_code == 201

    manager_headers = create_authenticated_user(
        client,
        monkeypatch,
        "approval-obs-manager@example.com",
    )
    manager_id = UUID(client.get("/api/v1/auth/me", headers=manager_headers).json()["id"])
    add_organization_member(test_db, organization.json()["id"], manager_id, "manager")
    manager_org_headers = organization_headers(manager_headers, organization.json()["id"])

    approve_resp = client.post(
        f"/api/v1/automations/executions/{exec_a.json()['id']}/approve",
        headers=manager_org_headers,
    )
    assert approve_resp.status_code == 200, approve_resp.text
    approve_data = approve_resp.json()
    assert approve_data["status"] == "pending"
    assert approve_data["attempt_count"] == 0
    assert approve_data["max_attempts"] == 3
    assert approve_data["next_retry_at"] is None
    assert datetime.fromisoformat(approve_data["updated_at"]) is not None
    assert "locked_by" not in approve_data
    assert "locked_at" not in approve_data

    reject_resp = client.post(
        f"/api/v1/automations/executions/{exec_b.json()['id']}/reject",
        json={"reason": "Rejected during observability metadata verification."},
        headers=manager_org_headers,
    )
    assert reject_resp.status_code == 200, reject_resp.text
    reject_data = reject_resp.json()
    assert reject_data["status"] == "cancelled"
    assert reject_data["attempt_count"] == 0
    assert reject_data["max_attempts"] == 3
    assert reject_data["next_retry_at"] is None
    assert datetime.fromisoformat(reject_data["updated_at"]) is not None
    assert "locked_by" not in reject_data
    assert "locked_at" not in reject_data


def test_cancel_execution_api_flow_rbac_and_isolation(client, monkeypatch, test_db):
    _, organization, owner_headers = create_owner_organization(
        client,
        monkeypatch,
        "cancel-api-owner@example.com",
        "Cancel API Org",
        "cancel-api-org@example.com",
    )
    _, _, other_headers = create_owner_organization(
        client,
        monkeypatch,
        "cancel-api-other@example.com",
        "Other Cancel API Org",
        "other-cancel-api-org@example.com",
    )

    workflow = create_workflow(client, owner_headers)
    execution_id = create_execution(client, owner_headers, workflow.json()["id"]).json()["id"]
    endpoint = f"/api/v1/automations/executions/{execution_id}/cancel"

    # Unauthenticated -> 401.
    assert client.post(endpoint).status_code == 401

    # Staff -> 403.
    staff_headers = create_authenticated_user(client, monkeypatch, "cancel-api-staff@example.com")
    staff_id = UUID(client.get("/api/v1/auth/me", headers=staff_headers).json()["id"])
    add_organization_member(test_db, organization.json()["id"], staff_id, "staff")
    staff_org_headers = organization_headers(staff_headers, organization.json()["id"])
    assert client.post(endpoint, headers=staff_org_headers).status_code == 403

    # Cross-org -> 404.
    assert client.post(endpoint, headers=other_headers).status_code == 404

    # Authorized cancel -> 200 with observability metadata and no lock fields.
    resp = client.post(endpoint, json={"reason": "No longer needed."}, headers=owner_headers)
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["status"] == "cancelled"
    assert data["attempt_count"] == 0
    assert data["max_attempts"] == 3
    assert data["next_retry_at"] is None
    assert datetime.fromisoformat(data["updated_at"]) is not None
    assert "locked_by" not in data
    assert "locked_at" not in data

    # Repeated cancel -> 409.
    assert client.post(endpoint, headers=owner_headers).status_code == 409


def test_retry_execution_api_flow_rbac_isolation_and_approval_reset(
    client,
    monkeypatch,
    test_db,
):
    _, organization, owner_headers = create_owner_organization(
        client,
        monkeypatch,
        "retry-api-owner@example.com",
        "Retry API Org",
        "retry-api-org@example.com",
    )
    _, _, other_headers = create_owner_organization(
        client,
        monkeypatch,
        "retry-api-other@example.com",
        "Other Retry API Org",
        "other-retry-api-org@example.com",
    )

    workflow = create_workflow(
        client,
        owner_headers,
        workflow_config={
            "action": "send_notification",
            "recipient_type": "organization",
            "subject": "Retry check",
            "message": "Manual retry approval preservation check.",
        },
    )
    exec_id = create_execution(client, owner_headers, workflow.json()["id"]).json()["id"]
    endpoint = f"/api/v1/automations/executions/{exec_id}/retry"

    # Unauthenticated -> 401.
    assert client.post(endpoint).status_code == 401

    # Staff -> 403.
    staff_headers = create_authenticated_user(client, monkeypatch, "retry-api-staff@example.com")
    staff_id = UUID(client.get("/api/v1/auth/me", headers=staff_headers).json()["id"])
    add_organization_member(test_db, organization.json()["id"], staff_id, "staff")
    staff_org_headers = organization_headers(staff_headers, organization.json()["id"])
    assert client.post(endpoint, headers=staff_org_headers).status_code == 403

    # Cross-org -> 404.
    assert client.post(endpoint, headers=other_headers).status_code == 404

    # Not failed yet -> 409.
    assert client.post(endpoint, headers=owner_headers).status_code == 409

    # Mark failed with exhausted attempts and stale prior approval.
    db = test_db()
    try:
        row = db.get(AutomationExecution, UUID(exec_id))
        row.status = "failed"
        row.attempt_count = 3
        row.error_message = "Failed after max attempts."
        row.approved_by = UUID(client.get("/api/v1/auth/me", headers=owner_headers).json()["id"])
        row.approved_at = datetime.now(UTC)
        db.commit()
    finally:
        db.close()

    resp = client.post(endpoint, json={"reason": "SMTP recovered."}, headers=owner_headers)
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["status"] == "awaiting_approval"
    assert data["approved_by"] is None
    assert data["approved_at"] is None
    assert data["attempt_count"] == 0
    assert data["max_attempts"] == 3
    assert data["next_retry_at"] is None
    assert data["error_message"] is None
    assert datetime.fromisoformat(data["updated_at"]) is not None
    assert "locked_by" not in data
    assert "locked_at" not in data

    # Duplicate retry while awaiting approval -> 409.
    assert client.post(endpoint, headers=owner_headers).status_code == 409


def test_execution_summary_empty_organization_and_auth(client, monkeypatch, test_db):
    _, organization, owner_headers = create_owner_organization(
        client,
        monkeypatch,
        "summary-empty-owner@example.com",
        "Summary Empty Org",
        "summary-empty-org@example.com",
    )

    endpoint = "/api/v1/automations/executions/summary"
    assert client.get(endpoint).status_code == 401

    resp = client.get(endpoint, headers=owner_headers)
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["total"] == 0
    assert data["pending"] == 0
    assert data["running"] == 0
    assert data["awaiting_approval"] == 0
    assert data["completed"] == 0
    assert data["failed"] == 0
    assert data["cancelled"] == 0
    assert data["scheduled_retries"] == 0
    assert data["retry_due"] == 0
    assert data["failed_retry_eligible"] == 0
    assert data["exhausted_attempts"] == 0
    assert data["stale_running"] == 0
    assert data["oldest_pending_at"] is None
    assert data["oldest_running_at"] is None
    assert data["lease_timeout_seconds"] == 180
    assert datetime.fromisoformat(data["generated_at"]).tzinfo is not None

    # Staff retains existing read access.
    staff_headers = create_authenticated_user(client, monkeypatch, "summary-staff@example.com")
    staff_id = UUID(client.get("/api/v1/auth/me", headers=staff_headers).json()["id"])
    add_organization_member(test_db, organization.json()["id"], staff_id, "staff")
    staff_org_headers = organization_headers(staff_headers, organization.json()["id"])
    assert client.get(endpoint, headers=staff_org_headers).status_code == 200


def test_execution_summary_aggregates_statuses_retries_stale_and_isolates_orgs(
    client,
    monkeypatch,
    test_db,
):
    _, org_a, owner_a_headers = create_owner_organization(
        client,
        monkeypatch,
        "summary-a-owner@example.com",
        "Summary Org A",
        "summary-a-org@example.com",
    )
    _, org_b, owner_b_headers = create_owner_organization(
        client,
        monkeypatch,
        "summary-b-owner@example.com",
        "Summary Org B",
        "summary-b-org@example.com",
    )

    wf_a = create_workflow(client, owner_a_headers).json()["id"]
    wf_b = create_workflow(client, owner_b_headers).json()["id"]

    now = datetime.now(UTC)
    oldest_pending = now - timedelta(minutes=20)
    newer_pending = now - timedelta(minutes=10)
    stale_lock = now - timedelta(seconds=240)
    fresh_lock = now - timedelta(seconds=30)

    db = test_db()
    try:
        rows_a = [
            # Plain pending (oldest)
            AutomationExecution(
                organization_id=UUID(org_a.json()["id"]),
                workflow_id=UUID(wf_a),
                status="pending",
                action_snapshot={"action": "read_business_data"},
                input_data={"secret": "do-not-expose-input"},
                attempt_count=0,
                max_attempts=3,
                created_at=oldest_pending,
            ),
            # Pending with retry DUE
            AutomationExecution(
                organization_id=UUID(org_a.json()["id"]),
                workflow_id=UUID(wf_a),
                status="pending",
                action_snapshot={"action": "read_business_data"},
                attempt_count=1,
                max_attempts=3,
                next_retry_at=now - timedelta(seconds=10),
                created_at=newer_pending,
            ),
            # Pending with retry scheduled in FUTURE
            AutomationExecution(
                organization_id=UUID(org_a.json()["id"]),
                workflow_id=UUID(wf_a),
                status="pending",
                action_snapshot={"action": "read_business_data"},
                attempt_count=1,
                max_attempts=3,
                next_retry_at=now + timedelta(seconds=60),
                created_at=now - timedelta(minutes=5),
            ),
            # Fresh running
            AutomationExecution(
                organization_id=UUID(org_a.json()["id"]),
                workflow_id=UUID(wf_a),
                status="running",
                action_snapshot={"action": "read_business_data"},
                attempt_count=1,
                max_attempts=3,
                locked_at=fresh_lock,
                locked_by="worker-fresh-secret",
            ),
            # Stale running
            AutomationExecution(
                organization_id=UUID(org_a.json()["id"]),
                workflow_id=UUID(wf_a),
                status="running",
                action_snapshot={"action": "read_business_data"},
                attempt_count=1,
                max_attempts=3,
                locked_at=stale_lock,
                locked_by="worker-stale-secret",
            ),
            # Awaiting approval
            AutomationExecution(
                organization_id=UUID(org_a.json()["id"]),
                workflow_id=UUID(wf_a),
                status="awaiting_approval",
                requires_approval=True,
                risk_level="high",
                action_snapshot={"action": "send_notification"},
                attempt_count=0,
                max_attempts=3,
            ),
            # Completed
            AutomationExecution(
                organization_id=UUID(org_a.json()["id"]),
                workflow_id=UUID(wf_a),
                status="completed",
                action_snapshot={"action": "read_business_data"},
                output_data={"secret": "do-not-expose-output"},
                attempt_count=1,
                max_attempts=3,
                completed_at=now,
            ),
            # Failed with exhausted attempts (eligible for manual retry)
            AutomationExecution(
                organization_id=UUID(org_a.json()["id"]),
                workflow_id=UUID(wf_a),
                status="failed",
                action_snapshot={"action": "read_business_data"},
                error_message="secret-error-text",
                attempt_count=3,
                max_attempts=3,
                completed_at=now,
            ),
            # Failed with attempts remaining (still eligible for manual retry)
            AutomationExecution(
                organization_id=UUID(org_a.json()["id"]),
                workflow_id=UUID(wf_a),
                status="failed",
                action_snapshot={"action": "read_business_data"},
                attempt_count=1,
                max_attempts=3,
                completed_at=now,
            ),
            # Cancelled
            AutomationExecution(
                organization_id=UUID(org_a.json()["id"]),
                workflow_id=UUID(wf_a),
                status="cancelled",
                action_snapshot={"action": "read_business_data"},
                attempt_count=0,
                max_attempts=3,
                completed_at=now,
            ),
        ]
        # Org B row that MUST NOT leak into Org A's summary.
        row_b = AutomationExecution(
            organization_id=UUID(org_b.json()["id"]),
            workflow_id=UUID(wf_b),
            status="failed",
            action_snapshot={"action": "read_business_data"},
            attempt_count=3,
            max_attempts=3,
            created_at=now - timedelta(days=5),
        )
        db.add_all([*rows_a, row_b])
        db.commit()
    finally:
        db.close()

    resp = client.get("/api/v1/automations/executions/summary", headers=owner_a_headers)
    assert resp.status_code == 200, resp.text
    data = resp.json()

    assert data["total"] == 10
    assert data["pending"] == 3
    assert data["running"] == 2
    assert data["awaiting_approval"] == 1
    assert data["completed"] == 1
    assert data["failed"] == 2
    assert data["cancelled"] == 1
    assert (
        data["pending"]
        + data["running"]
        + data["awaiting_approval"]
        + data["completed"]
        + data["failed"]
        + data["cancelled"]
        == data["total"]
    )

    assert data["scheduled_retries"] == 2
    assert data["retry_due"] == 1
    assert data["failed_retry_eligible"] == 2
    assert data["exhausted_attempts"] == 1
    assert data["stale_running"] == 1

    assert datetime.fromisoformat(data["oldest_pending_at"]) == oldest_pending
    assert datetime.fromisoformat(data["oldest_running_at"]) == stale_lock

    serialized = str(data)
    for forbidden in (
        "do-not-expose-input",
        "do-not-expose-output",
        "worker-fresh-secret",
        "worker-stale-secret",
        "secret-error-text",
        "action_snapshot",
        "locked_by",
        "locked_at",
    ):
        assert forbidden not in serialized

    # Org B summary reflects only Org B's single failed execution.
    resp_b = client.get("/api/v1/automations/executions/summary", headers=owner_b_headers)
    assert resp_b.status_code == 200, resp_b.text
    data_b = resp_b.json()
    assert data_b["total"] == 1
    assert data_b["failed"] == 1
    assert data_b["pending"] == 0
    assert data_b["oldest_pending_at"] is None
    assert data_b["oldest_running_at"] is None


def test_execution_summary_exhausted_attempts_counts_only_failed(
    client,
    monkeypatch,
    test_db,
):
    _, org_a, owner_a_headers = create_owner_organization(
        client,
        monkeypatch,
        "exhausted-a-owner@example.com",
        "Exhausted Org A",
        "exhausted-a-org@example.com",
    )
    _, org_b, owner_b_headers = create_owner_organization(
        client,
        monkeypatch,
        "exhausted-b-owner@example.com",
        "Exhausted Org B",
        "exhausted-b-org@example.com",
    )

    wf_a = create_workflow(client, owner_a_headers).json()["id"]
    wf_b = create_workflow(client, owner_b_headers).json()["id"]
    now = datetime.now(UTC)

    db = test_db()
    try:
        db.add_all(
            [
                # Failed at max attempts: MUST be counted.
                AutomationExecution(
                    organization_id=UUID(org_a.json()["id"]),
                    workflow_id=UUID(wf_a),
                    status="failed",
                    action_snapshot={"action": "read_business_data"},
                    attempt_count=3,
                    max_attempts=3,
                    completed_at=now,
                ),
                # Failed below max attempts: MUST NOT be counted.
                AutomationExecution(
                    organization_id=UUID(org_a.json()["id"]),
                    workflow_id=UUID(wf_a),
                    status="failed",
                    action_snapshot={"action": "read_business_data"},
                    attempt_count=2,
                    max_attempts=3,
                    completed_at=now,
                ),
                # Completed at max attempts: MUST NOT be counted.
                AutomationExecution(
                    organization_id=UUID(org_a.json()["id"]),
                    workflow_id=UUID(wf_a),
                    status="completed",
                    action_snapshot={"action": "read_business_data"},
                    attempt_count=3,
                    max_attempts=3,
                    completed_at=now,
                ),
                # Cancelled at max attempts: MUST NOT be counted.
                AutomationExecution(
                    organization_id=UUID(org_a.json()["id"]),
                    workflow_id=UUID(wf_a),
                    status="cancelled",
                    action_snapshot={"action": "read_business_data"},
                    attempt_count=3,
                    max_attempts=3,
                    completed_at=now,
                ),
                # Org B failed at max attempts: MUST NOT leak into Org A.
                AutomationExecution(
                    organization_id=UUID(org_b.json()["id"]),
                    workflow_id=UUID(wf_b),
                    status="failed",
                    action_snapshot={"action": "read_business_data"},
                    attempt_count=3,
                    max_attempts=3,
                    completed_at=now,
                ),
            ]
        )
        db.commit()
    finally:
        db.close()

    resp_a = client.get("/api/v1/automations/executions/summary", headers=owner_a_headers)
    assert resp_a.status_code == 200, resp_a.text
    data_a = resp_a.json()
    assert data_a["total"] == 4
    assert data_a["failed"] == 2
    assert data_a["completed"] == 1
    assert data_a["cancelled"] == 1
    assert data_a["exhausted_attempts"] == 1

    resp_b = client.get("/api/v1/automations/executions/summary", headers=owner_b_headers)
    assert resp_b.status_code == 200, resp_b.text
    data_b = resp_b.json()
    assert data_b["total"] == 1
    assert data_b["failed"] == 1
    assert data_b["exhausted_attempts"] == 1
