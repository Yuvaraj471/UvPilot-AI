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


def test_create_project_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_owner@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Test Agency",
        "agency@example.com",
    )

    assert organization.status_code == 201, organization.text

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    response = client.post(
        "/api/v1/projects",
        json={
            "name": "Website Redesign",
            "description": "Redesign the agency website",
            "status": "planning",
            "priority": "high",
        },
        headers=headers,
    )

    assert response.status_code == 201, response.text

    data = response.json()

    assert data["name"] == "Website Redesign"
    assert data["status"] == "planning"
    assert data["priority"] == "high"
    assert data["organization_id"] == organization.json()["id"]


def test_create_project_requires_name(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_validation@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Validation Agency",
        "validation@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    response = client.post(
        "/api/v1/projects",
        json={
            "description": "A project without a name",
        },
        headers=headers,
    )

    assert response.status_code == 422


def test_create_project_rejects_invalid_status(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_status@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Status Agency",
        "status@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    response = client.post(
        "/api/v1/projects",
        json={
            "name": "Invalid Status Project",
            "status": "invalid_status",
        },
        headers=headers,
    )

    assert response.status_code == 422


def test_create_project_rejects_invalid_priority(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_priority@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Priority Agency",
        "priority@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    response = client.post(
        "/api/v1/projects",
        json={
            "name": "Invalid Priority Project",
            "priority": "critical",
        },
        headers=headers,
    )

    assert response.status_code == 422


def test_create_project_rejects_invalid_date_range(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_dates@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Date Agency",
        "dates@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    response = client.post(
        "/api/v1/projects",
        json={
            "name": "Invalid Date Project",
            "start_date": "2026-12-20",
            "due_date": "2026-12-19",
        },
        headers=headers,
    )

    assert response.status_code == 422


def test_create_project_rejects_client_from_another_organization(
    client,
    monkeypatch,
    test_db,
):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_owner_a@example.com",
    )

    organization_a = create_organization(
        client,
        owner_headers,
        "Agency A",
        "agency_a@example.com",
    )

    organization_b_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_owner_b@example.com",
    )

    organization_b = create_organization(
        client,
        organization_b_headers,
        "Agency B",
        "agency_b@example.com",
    )

    client_headers = organization_headers(
        organization_b_headers,
        organization_b.json()["id"],
    )

    client_response = client.post(
        "/api/v1/clients",
        json={"name": "Agency B Client"},
        headers=client_headers,
    )

    assert client_response.status_code == 201, client_response.text

    project_headers = organization_headers(
        owner_headers,
        organization_a.json()["id"],
    )

    response = client.post(
        "/api/v1/projects",
        json={
            "name": "Cross Organization Project",
            "client_id": client_response.json()["id"],
        },
        headers=project_headers,
    )

    assert response.status_code == 422


def test_get_project_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_get@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Project Get Agency",
        "project_get_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    created = client.post(
        "/api/v1/projects",
        json={"name": "Retrieval Test Project"},
        headers=headers,
    )

    assert created.status_code == 201, created.text

    project_id = created.json()["id"]

    response = client.get(
        f"/api/v1/projects/{project_id}",
        headers=headers,
    )

    assert response.status_code == 200, response.text
    assert response.json()["id"] == project_id
    assert response.json()["name"] == "Retrieval Test Project"


def test_get_project_not_found(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_missing@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Missing Project Agency",
        "missing_project@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    response = client.get(
        "/api/v1/projects/00000000-0000-0000-0000-000000000000",
        headers=headers,
    )

    assert response.status_code == 404


def test_list_projects_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_list@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Project List Agency",
        "project_list_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    project_names = [
        "Website Redesign",
        "Mobile App Development",
        "CRM Integration",
    ]

    for name in project_names:
        response = client.post(
            "/api/v1/projects",
            json={"name": name},
            headers=headers,
        )
        assert response.status_code == 201, response.text

    response = client.get(
        "/api/v1/projects",
        headers=headers,
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["total"] == 3
    assert len(data["items"]) == 3
    assert {project["name"] for project in data["items"]} == set(project_names)


def test_list_projects_search(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_search@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Search Agency",
        "search_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    for name in [
        "Website Redesign",
        "Mobile App Development",
        "Website Maintenance",
    ]:
        response = client.post(
            "/api/v1/projects",
            json={"name": name},
            headers=headers,
        )
        assert response.status_code == 201, response.text

    response = client.get(
        "/api/v1/projects",
        params={"search": "Website"},
        headers=headers,
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["total"] == 2
    assert all("Website" in project["name"] for project in data["items"])


def test_list_projects_status_filter(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_filter@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Filter Agency",
        "filter_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    projects = [
        ("Active Website", "active"),
        ("Planning Mobile App", "planning"),
        ("Active CRM", "active"),
    ]

    for name, status in projects:
        response = client.post(
            "/api/v1/projects",
            json={"name": name, "status": status},
            headers=headers,
        )
        assert response.status_code == 201, response.text

    response = client.get(
        "/api/v1/projects",
        params={"status": "active"},
        headers=headers,
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["total"] == 2
    assert all(project["status"] == "active" for project in data["items"])


def test_update_project_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_update@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Update Agency",
        "update_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    created = client.post(
        "/api/v1/projects",
        json={"name": "Original Project"},
        headers=headers,
    )

    assert created.status_code == 201, created.text

    project_id = created.json()["id"]

    response = client.patch(
        f"/api/v1/projects/{project_id}",
        json={
            "name": "Updated Project",
            "status": "active",
            "priority": "urgent",
        },
        headers=headers,
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["id"] == project_id
    assert data["name"] == "Updated Project"
    assert data["status"] == "active"
    assert data["priority"] == "urgent"


def test_update_project_partial(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_partial@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Partial Update Agency",
        "partial_update@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    created = client.post(
        "/api/v1/projects",
        json={
            "name": "Original Project",
            "status": "planning",
            "priority": "high",
        },
        headers=headers,
    )

    assert created.status_code == 201, created.text

    project_id = created.json()["id"]

    response = client.patch(
        f"/api/v1/projects/{project_id}",
        json={"name": "Renamed Project"},
        headers=headers,
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["name"] == "Renamed Project"
    assert data["status"] == "planning"
    assert data["priority"] == "high"


def test_update_project_rejects_invalid_due_date(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_due_date@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Due Date Agency",
        "due_date@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    created = client.post(
        "/api/v1/projects",
        json={
            "name": "Date Validation Project",
            "start_date": "2026-12-20",
            "due_date": "2026-12-30",
        },
        headers=headers,
    )

    assert created.status_code == 201, created.text

    project_id = created.json()["id"]

    response = client.patch(
        f"/api/v1/projects/{project_id}",
        json={"due_date": "2026-12-19"},
        headers=headers,
    )

    assert response.status_code == 422


def test_delete_project_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_delete@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Delete Agency",
        "delete_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    created = client.post(
        "/api/v1/projects",
        json={"name": "Project To Delete"},
        headers=headers,
    )

    assert created.status_code == 201, created.text

    project_id = created.json()["id"]

    response = client.delete(
        f"/api/v1/projects/{project_id}",
        headers=headers,
    )

    assert response.status_code == 204

    deleted = client.get(
        f"/api/v1/projects/{project_id}",
        headers=headers,
    )

    assert deleted.status_code == 404


def test_delete_project_cascades_to_tasks(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_cascade@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Cascade Agency",
        "cascade_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    project = client.post(
        "/api/v1/projects",
        json={"name": "Project With Tasks"},
        headers=headers,
    )

    assert project.status_code == 201, project.text

    project_id = project.json()["id"]

    task = client.post(
        "/api/v1/tasks",
        json={
            "project_id": project_id,
            "title": "Task To Be Cascaded",
        },
        headers=headers,
    )

    assert task.status_code == 201, task.text

    task_id = task.json()["id"]

    deletion = client.delete(
        f"/api/v1/projects/{project_id}",
        headers=headers,
    )

    assert deletion.status_code == 204

    task_response = client.get(
        f"/api/v1/tasks/{task_id}",
        headers=headers,
    )

    assert task_response.status_code == 404


def test_create_task_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_owner@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Task Agency",
        "task_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    project = client.post(
        "/api/v1/projects",
        json={"name": "Task Management Project"},
        headers=headers,
    )

    assert project.status_code == 201, project.text

    response = client.post(
        "/api/v1/tasks",
        json={
            "project_id": project.json()["id"],
            "title": "Build Login Page",
            "description": "Implement authentication UI",
            "status": "todo",
            "priority": "high",
        },
        headers=headers,
    )

    assert response.status_code == 201, response.text

    data = response.json()

    assert data["title"] == "Build Login Page"
    assert data["status"] == "todo"
    assert data["priority"] == "high"
    assert data["project_id"] == project.json()["id"]
    assert data["organization_id"] == organization.json()["id"]


def test_create_task_requires_project_id(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_validation@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Task Validation Agency",
        "task_validation_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    response = client.post(
        "/api/v1/tasks",
        json={
            "title": "Task Without Project",
        },
        headers=headers,
    )

    assert response.status_code == 422


def test_create_task_rejects_nonexistent_project(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_invalid_project@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Invalid Project Agency",
        "invalid_project_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    response = client.post(
        "/api/v1/tasks",
        json={
            "project_id": "00000000-0000-0000-0000-000000000000",
            "title": "Task With Invalid Project",
        },
        headers=headers,
    )

    assert response.status_code == 422


def test_create_task_rejects_project_from_another_organization(
    client,
    monkeypatch,
):
    owner_a_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_owner_a@example.com",
    )

    organization_a = create_organization(
        client,
        owner_a_headers,
        "Task Agency A",
        "task_agency_a@example.com",
    )

    owner_b_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_owner_b@example.com",
    )

    organization_b = create_organization(
        client,
        owner_b_headers,
        "Task Agency B",
        "task_agency_b@example.com",
    )

    organization_b_scoped_headers = organization_headers(
        owner_b_headers,
        organization_b.json()["id"],
    )

    project = client.post(
        "/api/v1/projects",
        json={"name": "Agency B Project"},
        headers=organization_b_scoped_headers,
    )

    assert project.status_code == 201, project.text

    organization_a_scoped_headers = organization_headers(
        owner_a_headers,
        organization_a.json()["id"],
    )

    response = client.post(
        "/api/v1/tasks",
        json={
            "project_id": project.json()["id"],
            "title": "Unauthorized Cross-Organization Task",
        },
        headers=organization_a_scoped_headers,
    )

    assert response.status_code == 422


def test_get_task_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_get@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Task Get Agency",
        "task_get_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    project = client.post(
        "/api/v1/projects",
        json={"name": "Task Retrieval Project"},
        headers=headers,
    )

    assert project.status_code == 201, project.text

    task = client.post(
        "/api/v1/tasks",
        json={
            "project_id": project.json()["id"],
            "title": "Retrieval Test Task",
        },
        headers=headers,
    )

    assert task.status_code == 201, task.text

    task_id = task.json()["id"]

    response = client.get(
        f"/api/v1/tasks/{task_id}",
        headers=headers,
    )

    assert response.status_code == 200, response.text
    assert response.json()["id"] == task_id
    assert response.json()["title"] == "Retrieval Test Task"


def test_get_task_not_found(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_missing@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Missing Task Agency",
        "missing_task@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    response = client.get(
        "/api/v1/tasks/00000000-0000-0000-0000-000000000000",
        headers=headers,
    )

    assert response.status_code == 404


def test_list_tasks_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_list@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Task List Agency",
        "task_list_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    project = client.post(
        "/api/v1/projects",
        json={"name": "Task Listing Project"},
        headers=headers,
    )

    assert project.status_code == 201, project.text

    project_id = project.json()["id"]

    task_titles = [
        "Build Login Page",
        "Create Dashboard",
        "Implement API",
    ]

    for title in task_titles:
        response = client.post(
            "/api/v1/tasks",
            json={
                "project_id": project_id,
                "title": title,
            },
            headers=headers,
        )
        assert response.status_code == 201, response.text

    response = client.get(
        "/api/v1/tasks",
        headers=headers,
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["total"] == 3
    assert len(data["items"]) == 3
    assert {task["title"] for task in data["items"]} == set(task_titles)


def test_list_tasks_search(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_search@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Task Search Agency",
        "task_search_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    project = client.post(
        "/api/v1/projects",
        json={"name": "Task Search Project"},
        headers=headers,
    )

    assert project.status_code == 201, project.text

    project_id = project.json()["id"]

    for title in [
        "Build Login Page",
        "Create Dashboard",
        "Build Registration Form",
    ]:
        response = client.post(
            "/api/v1/tasks",
            json={
                "project_id": project_id,
                "title": title,
            },
            headers=headers,
        )
        assert response.status_code == 201, response.text

    response = client.get(
        "/api/v1/tasks",
        params={"search": "Build"},
        headers=headers,
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["total"] == 2
    assert all("Build" in task["title"] for task in data["items"])


def test_list_tasks_status_filter(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_status_filter@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Task Status Agency",
        "task_status_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    project = client.post(
        "/api/v1/projects",
        json={"name": "Task Status Project"},
        headers=headers,
    )

    assert project.status_code == 201, project.text

    project_id = project.json()["id"]

    tasks = [
        ("Build Login", "todo"),
        ("Create Dashboard", "in_progress"),
        ("Implement API", "in_progress"),
    ]

    for title, status in tasks:
        response = client.post(
            "/api/v1/tasks",
            json={
                "project_id": project_id,
                "title": title,
                "status": status,
            },
            headers=headers,
        )
        assert response.status_code == 201, response.text

    response = client.get(
        "/api/v1/tasks",
        params={"status": "in_progress"},
        headers=headers,
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["total"] == 2
    assert all(task["status"] == "in_progress" for task in data["items"])


def test_list_tasks_project_filter(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_project_filter@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Task Project Filter Agency",
        "task_project_filter@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    project_ids = []

    for name in ["Project Alpha", "Project Beta"]:
        project = client.post(
            "/api/v1/projects",
            json={"name": name},
            headers=headers,
        )

        assert project.status_code == 201, project.text
        project_ids.append(project.json()["id"])

    for project_id, title in [
        (project_ids[0], "Alpha Task One"),
        (project_ids[0], "Alpha Task Two"),
        (project_ids[1], "Beta Task One"),
    ]:
        response = client.post(
            "/api/v1/tasks",
            json={
                "project_id": project_id,
                "title": title,
            },
            headers=headers,
        )

        assert response.status_code == 201, response.text

    response = client.get(
        "/api/v1/tasks",
        params={"project_id": project_ids[0]},
        headers=headers,
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["total"] == 2
    assert all(task["project_id"] == project_ids[0] for task in data["items"])


def test_update_task_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_update@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Task Update Agency",
        "task_update_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    project = client.post(
        "/api/v1/projects",
        json={"name": "Task Update Project"},
        headers=headers,
    )

    assert project.status_code == 201, project.text

    task = client.post(
        "/api/v1/tasks",
        json={
            "project_id": project.json()["id"],
            "title": "Original Task",
        },
        headers=headers,
    )

    assert task.status_code == 201, task.text

    task_id = task.json()["id"]

    response = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={
            "title": "Updated Task",
            "status": "in_progress",
            "priority": "urgent",
        },
        headers=headers,
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["id"] == task_id
    assert data["title"] == "Updated Task"
    assert data["status"] == "in_progress"
    assert data["priority"] == "urgent"


def test_update_task_partial(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_partial@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Task Partial Agency",
        "task_partial_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    project = client.post(
        "/api/v1/projects",
        json={"name": "Task Partial Project"},
        headers=headers,
    )

    assert project.status_code == 201, project.text

    task = client.post(
        "/api/v1/tasks",
        json={
            "project_id": project.json()["id"],
            "title": "Original Task",
            "status": "in_progress",
            "priority": "high",
        },
        headers=headers,
    )

    assert task.status_code == 201, task.text

    task_id = task.json()["id"]

    response = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"title": "Renamed Task"},
        headers=headers,
    )

    assert response.status_code == 200, response.text

    data = response.json()

    assert data["title"] == "Renamed Task"
    assert data["status"] == "in_progress"
    assert data["priority"] == "high"


def test_update_task_rejects_null_project_id(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_null_project@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Task Null Project Agency",
        "task_null_project_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    project = client.post(
        "/api/v1/projects",
        json={"name": "Required Project"},
        headers=headers,
    )

    assert project.status_code == 201, project.text

    task = client.post(
        "/api/v1/tasks",
        json={
            "project_id": project.json()["id"],
            "title": "Task With Required Project",
        },
        headers=headers,
    )

    assert task.status_code == 201, task.text

    response = client.patch(
        f"/api/v1/tasks/{task.json()['id']}",
        json={"project_id": None},
        headers=headers,
    )

    assert response.status_code == 422


def test_update_task_rejects_project_from_another_organization(
    client,
    monkeypatch,
):
    owner_a_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_move_owner_a@example.com",
    )

    organization_a = create_organization(
        client,
        owner_a_headers,
        "Task Move Agency A",
        "task_move_a@example.com",
    )

    owner_b_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_move_owner_b@example.com",
    )

    organization_b = create_organization(
        client,
        owner_b_headers,
        "Task Move Agency B",
        "task_move_b@example.com",
    )

    headers_a = organization_headers(
        owner_a_headers,
        organization_a.json()["id"],
    )

    headers_b = organization_headers(
        owner_b_headers,
        organization_b.json()["id"],
    )

    project_a = client.post(
        "/api/v1/projects",
        json={"name": "Agency A Project"},
        headers=headers_a,
    )

    project_b = client.post(
        "/api/v1/projects",
        json={"name": "Agency B Project"},
        headers=headers_b,
    )

    assert project_a.status_code == 201, project_a.text
    assert project_b.status_code == 201, project_b.text

    task = client.post(
        "/api/v1/tasks",
        json={
            "project_id": project_a.json()["id"],
            "title": "Agency A Task",
        },
        headers=headers_a,
    )

    assert task.status_code == 201, task.text

    response = client.patch(
        f"/api/v1/tasks/{task.json()['id']}",
        json={"project_id": project_b.json()["id"]},
        headers=headers_a,
    )

    assert response.status_code == 422


def test_delete_task_success(client, monkeypatch):
    auth_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_delete@example.com",
    )

    organization = create_organization(
        client,
        auth_headers,
        "Task Delete Agency",
        "task_delete_agency@example.com",
    )

    headers = organization_headers(
        auth_headers,
        organization.json()["id"],
    )

    project = client.post(
        "/api/v1/projects",
        json={"name": "Task Delete Project"},
        headers=headers,
    )

    assert project.status_code == 201, project.text

    task = client.post(
        "/api/v1/tasks",
        json={
            "project_id": project.json()["id"],
            "title": "Task To Delete",
        },
        headers=headers,
    )

    assert task.status_code == 201, task.text

    task_id = task.json()["id"]

    response = client.delete(
        f"/api/v1/tasks/{task_id}",
        headers=headers,
    )

    assert response.status_code == 204

    deleted = client.get(
        f"/api/v1/tasks/{task_id}",
        headers=headers,
    )

    assert deleted.status_code == 404


def test_staff_cannot_delete_project(client, monkeypatch, test_db):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_permission_owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Permission Agency",
        "permission_agency@example.com",
    )

    member_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_permission_staff@example.com",
    )

    db = test_db()

    try:
        member = db.scalar(select(User).where(User.email == "project_permission_staff@example.com"))
        assert member is not None
        member_id = member.id
    finally:
        db.close()

    add_organization_member(
        test_db,
        organization.json()["id"],
        member_id,
        "staff",
    )

    project_headers = organization_headers(
        owner_headers,
        organization.json()["id"],
    )

    project = client.post(
        "/api/v1/projects",
        json={"name": "Protected Project"},
        headers=project_headers,
    )

    assert project.status_code == 201, project.text

    staff_headers = organization_headers(
        member_headers,
        organization.json()["id"],
    )

    response = client.delete(
        f"/api/v1/projects/{project.json()['id']}",
        headers=staff_headers,
    )

    assert response.status_code == 403


def test_staff_cannot_delete_task(client, monkeypatch, test_db):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_permission_owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Task Permission Agency",
        "task_permission_agency@example.com",
    )

    member_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_permission_staff@example.com",
    )

    db = test_db()

    try:
        member = db.scalar(select(User).where(User.email == "task_permission_staff@example.com"))
        assert member is not None
        member_id = member.id
    finally:
        db.close()

    add_organization_member(
        test_db,
        organization.json()["id"],
        member_id,
        "staff",
    )

    owner_scoped_headers = organization_headers(
        owner_headers,
        organization.json()["id"],
    )

    project = client.post(
        "/api/v1/projects",
        json={"name": "Protected Task Project"},
        headers=owner_scoped_headers,
    )

    assert project.status_code == 201, project.text

    task = client.post(
        "/api/v1/tasks",
        json={
            "project_id": project.json()["id"],
            "title": "Protected Task",
        },
        headers=owner_scoped_headers,
    )

    assert task.status_code == 201, task.text

    staff_headers = organization_headers(
        member_headers,
        organization.json()["id"],
    )

    response = client.delete(
        f"/api/v1/tasks/{task.json()['id']}",
        headers=staff_headers,
    )

    assert response.status_code == 403


def test_staff_cannot_create_project(client, monkeypatch, test_db):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_create_owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Project Create Agency",
        "project_create_agency@example.com",
    )

    member_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_create_staff@example.com",
    )

    db = test_db()

    try:
        member = db.scalar(select(User).where(User.email == "project_create_staff@example.com"))
        assert member is not None
        member_id = member.id
    finally:
        db.close()

    add_organization_member(
        test_db,
        organization.json()["id"],
        member_id,
        "staff",
    )

    staff_headers = organization_headers(
        member_headers,
        organization.json()["id"],
    )

    response = client.post(
        "/api/v1/projects",
        json={"name": "Unauthorized Project"},
        headers=staff_headers,
    )

    assert response.status_code == 403


def test_staff_cannot_create_task(client, monkeypatch, test_db):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_create_owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Task Create Agency",
        "task_create_agency@example.com",
    )

    project_response = client.post(
        "/api/v1/projects",
        json={"name": "Staff Restricted Project"},
        headers=organization_headers(
            owner_headers,
            organization.json()["id"],
        ),
    )
    assert project_response.status_code == 201

    member_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_create_staff@example.com",
    )

    db = test_db()
    try:
        member = db.scalar(select(User).where(User.email == "task_create_staff@example.com"))
        assert member is not None
        member_id = member.id
    finally:
        db.close()

    add_organization_member(
        test_db,
        organization.json()["id"],
        member_id,
        "staff",
    )

    staff_headers = organization_headers(
        member_headers,
        organization.json()["id"],
    )

    response = client.post(
        "/api/v1/tasks",
        json={
            "project_id": project_response.json()["id"],
            "title": "Unauthorized Task",
        },
        headers=staff_headers,
    )

    assert response.status_code == 403


def test_staff_cannot_update_project(client, monkeypatch, test_db):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_update_owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Project Update Agency",
        "project_update_agency@example.com",
    )

    org_headers = organization_headers(
        owner_headers,
        organization.json()["id"],
    )

    project = client.post(
        "/api/v1/projects",
        json={"name": "Original Project"},
        headers=org_headers,
    )
    assert project.status_code == 201

    member_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_update_staff@example.com",
    )

    db = test_db()
    try:
        member = db.scalar(select(User).where(User.email == "project_update_staff@example.com"))
        assert member is not None
        member_id = member.id
    finally:
        db.close()

    add_organization_member(
        test_db,
        organization.json()["id"],
        member_id,
        "staff",
    )

    staff_headers = organization_headers(
        member_headers,
        organization.json()["id"],
    )

    response = client.patch(
        f"/api/v1/projects/{project.json()['id']}",
        json={"name": "Unauthorized Update"},
        headers=staff_headers,
    )

    assert response.status_code == 403


def test_staff_cannot_update_task(client, monkeypatch, test_db):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_update_owner@example.com",
    )

    organization = create_organization(
        client,
        owner_headers,
        "Task Update Agency",
        "task_update_agency@example.com",
    )

    org_headers = organization_headers(
        owner_headers,
        organization.json()["id"],
    )

    project = client.post(
        "/api/v1/projects",
        json={"name": "Task Update Project"},
        headers=org_headers,
    )
    assert project.status_code == 201

    task = client.post(
        "/api/v1/tasks",
        json={
            "project_id": project.json()["id"],
            "title": "Original Task",
        },
        headers=org_headers,
    )
    assert task.status_code == 201

    member_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_update_staff@example.com",
    )

    db = test_db()
    try:
        member = db.scalar(select(User).where(User.email == "task_update_staff@example.com"))
        assert member is not None
        member_id = member.id
    finally:
        db.close()

    add_organization_member(
        test_db,
        organization.json()["id"],
        member_id,
        "staff",
    )

    staff_headers = organization_headers(
        member_headers,
        organization.json()["id"],
    )

    response = client.patch(
        f"/api/v1/tasks/{task.json()['id']}",
        json={"title": "Unauthorized Update"},
        headers=staff_headers,
    )

    assert response.status_code == 403


def test_project_not_accessible_from_another_organization(
    client,
    monkeypatch,
):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_isolation_owner@example.com",
    )

    organization_a = create_organization(
        client,
        owner_headers,
        "Organization A",
        "project_isolation_a@example.com",
    )

    project = client.post(
        "/api/v1/projects",
        json={"name": "Private Project"},
        headers=organization_headers(
            owner_headers,
            organization_a.json()["id"],
        ),
    )
    assert project.status_code == 201

    other_headers = create_authenticated_user(
        client,
        monkeypatch,
        "project_isolation_other@example.com",
    )

    organization_b = create_organization(
        client,
        other_headers,
        "Organization B",
        "project_isolation_b@example.com",
    )

    response = client.get(
        f"/api/v1/projects/{project.json()['id']}",
        headers=organization_headers(
            other_headers,
            organization_b.json()["id"],
        ),
    )

    assert response.status_code == 404


def test_task_not_accessible_from_another_organization(
    client,
    monkeypatch,
):
    owner_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_isolation_owner@example.com",
    )

    organization_a = create_organization(
        client,
        owner_headers,
        "Task Organization A",
        "task_isolation_a@example.com",
    )

    org_a_headers = organization_headers(
        owner_headers,
        organization_a.json()["id"],
    )

    project = client.post(
        "/api/v1/projects",
        json={"name": "Private Task Project"},
        headers=org_a_headers,
    )
    assert project.status_code == 201

    task = client.post(
        "/api/v1/tasks",
        json={
            "project_id": project.json()["id"],
            "title": "Private Task",
        },
        headers=org_a_headers,
    )
    assert task.status_code == 201

    other_headers = create_authenticated_user(
        client,
        monkeypatch,
        "task_isolation_other@example.com",
    )

    organization_b = create_organization(
        client,
        other_headers,
        "Task Organization B",
        "task_isolation_b@example.com",
    )

    response = client.get(
        f"/api/v1/tasks/{task.json()['id']}",
        headers=organization_headers(
            other_headers,
            organization_b.json()["id"],
        ),
    )

    assert response.status_code == 404


def _setup_org_and_member(client, monkeypatch, test_db, prefix, role):
    """Create an owner, organization, and an active member with the given role."""

    owner_auth = create_authenticated_user(
        client,
        monkeypatch,
        f"{prefix}_owner@example.com",
    )

    organization = create_organization(
        client,
        owner_auth,
        f"{prefix} Organization",
        f"{prefix}_org@example.com",
    )
    assert organization.status_code == 201, organization.text
    org_id = organization.json()["id"]

    member_email = f"{prefix}_{role}@example.com"
    member_auth = create_authenticated_user(
        client,
        monkeypatch,
        member_email,
    )

    with test_db() as db:
        member = db.scalar(select(User).where(User.email == member_email))
        assert member is not None
        add_organization_member(test_db, org_id, member.id, role)

    owner_headers = organization_headers(owner_auth, org_id)
    member_headers = organization_headers(member_auth, org_id)

    return org_id, owner_headers, member_headers


def _create_sample_project_and_task(
    client,
    headers,
    project_name="RBAC Project",
    task_title="RBAC Task",
):
    """Create a project and child task using the supplied organization headers."""

    project = client.post(
        "/api/v1/projects",
        json={"name": project_name},
        headers=headers,
    )
    assert project.status_code == 201, project.text

    task = client.post(
        "/api/v1/tasks",
        json={
            "project_id": project.json()["id"],
            "title": task_title,
        },
        headers=headers,
    )
    assert task.status_code == 201, task.text

    return project.json(), task.json()


# ---------------------------------------------------------------------------
# Admin RBAC Tests (full CRUD + delete)
# ---------------------------------------------------------------------------


def test_admin_can_create_project(client, monkeypatch, test_db):
    org_id, _, admin_headers = _setup_org_and_member(
        client, monkeypatch, test_db, "admin_create_proj", "admin"
    )

    response = client.post(
        "/api/v1/projects",
        json={"name": "Admin Created Project", "status": "active", "priority": "high"},
        headers=admin_headers,
    )

    assert response.status_code == 201, response.text
    data = response.json()
    assert data["name"] == "Admin Created Project"
    assert data["status"] == "active"
    assert data["priority"] == "high"
    assert data["organization_id"] == org_id


def test_admin_can_create_task(client, monkeypatch, test_db):
    org_id, owner_headers, admin_headers = _setup_org_and_member(
        client, monkeypatch, test_db, "admin_create_task", "admin"
    )

    project = client.post(
        "/api/v1/projects",
        json={"name": "Project For Admin Task"},
        headers=owner_headers,
    )
    assert project.status_code == 201, project.text

    response = client.post(
        "/api/v1/tasks",
        json={
            "project_id": project.json()["id"],
            "title": "Admin Created Task",
            "status": "in_progress",
        },
        headers=admin_headers,
    )

    assert response.status_code == 201, response.text
    data = response.json()
    assert data["title"] == "Admin Created Task"
    assert data["project_id"] == project.json()["id"]
    assert data["status"] == "in_progress"
    assert data["organization_id"] == org_id


def test_admin_can_update_project(client, monkeypatch, test_db):
    _, owner_headers, admin_headers = _setup_org_and_member(
        client, monkeypatch, test_db, "admin_update_proj", "admin"
    )
    project, _ = _create_sample_project_and_task(client, owner_headers)

    response = client.patch(
        f"/api/v1/projects/{project['id']}",
        json={"name": "Admin Updated Project", "status": "completed"},
        headers=admin_headers,
    )

    assert response.status_code == 200, response.text
    data = response.json()
    assert data["id"] == project["id"]
    assert data["name"] == "Admin Updated Project"
    assert data["status"] == "completed"


def test_admin_can_update_task(client, monkeypatch, test_db):
    _, owner_headers, admin_headers = _setup_org_and_member(
        client, monkeypatch, test_db, "admin_update_task", "admin"
    )
    _, task = _create_sample_project_and_task(client, owner_headers)

    response = client.patch(
        f"/api/v1/tasks/{task['id']}",
        json={"title": "Admin Updated Task", "status": "review"},
        headers=admin_headers,
    )

    assert response.status_code == 200, response.text
    data = response.json()
    assert data["id"] == task["id"]
    assert data["title"] == "Admin Updated Task"
    assert data["status"] == "review"


def test_admin_can_delete_project(client, monkeypatch, test_db):
    _, owner_headers, admin_headers = _setup_org_and_member(
        client, monkeypatch, test_db, "admin_delete_proj", "admin"
    )
    project, task = _create_sample_project_and_task(client, owner_headers)

    response = client.delete(
        f"/api/v1/projects/{project['id']}",
        headers=admin_headers,
    )

    assert response.status_code == 204
    assert client.get(f"/api/v1/projects/{project['id']}", headers=owner_headers).status_code == 404
    assert client.get(f"/api/v1/tasks/{task['id']}", headers=owner_headers).status_code == 404


def test_admin_can_delete_task(client, monkeypatch, test_db):
    _, owner_headers, admin_headers = _setup_org_and_member(
        client, monkeypatch, test_db, "admin_delete_task", "admin"
    )
    project, task = _create_sample_project_and_task(client, owner_headers)

    response = client.delete(
        f"/api/v1/tasks/{task['id']}",
        headers=admin_headers,
    )

    assert response.status_code == 204
    assert client.get(f"/api/v1/tasks/{task['id']}", headers=owner_headers).status_code == 404
    assert client.get(f"/api/v1/projects/{project['id']}", headers=owner_headers).status_code == 200


# ---------------------------------------------------------------------------
# Manager RBAC Tests (create & update allowed; delete denied with 403)
# ---------------------------------------------------------------------------


def test_manager_can_create_project(client, monkeypatch, test_db):
    org_id, _, manager_headers = _setup_org_and_member(
        client, monkeypatch, test_db, "mgr_create_proj", "manager"
    )

    response = client.post(
        "/api/v1/projects",
        json={"name": "Manager Created Project", "status": "planning"},
        headers=manager_headers,
    )

    assert response.status_code == 201, response.text
    data = response.json()
    assert data["name"] == "Manager Created Project"
    assert data["organization_id"] == org_id


def test_manager_can_create_task(client, monkeypatch, test_db):
    org_id, owner_headers, manager_headers = _setup_org_and_member(
        client, monkeypatch, test_db, "mgr_create_task", "manager"
    )

    project = client.post(
        "/api/v1/projects",
        json={"name": "Project For Manager Task"},
        headers=owner_headers,
    )
    assert project.status_code == 201, project.text

    response = client.post(
        "/api/v1/tasks",
        json={
            "project_id": project.json()["id"],
            "title": "Manager Created Task",
            "priority": "urgent",
        },
        headers=manager_headers,
    )

    assert response.status_code == 201, response.text
    data = response.json()
    assert data["title"] == "Manager Created Task"
    assert data["priority"] == "urgent"
    assert data["project_id"] == project.json()["id"]
    assert data["organization_id"] == org_id


def test_manager_can_update_project(client, monkeypatch, test_db):
    _, owner_headers, manager_headers = _setup_org_and_member(
        client, monkeypatch, test_db, "mgr_update_proj", "manager"
    )
    project, _ = _create_sample_project_and_task(client, owner_headers)

    response = client.patch(
        f"/api/v1/projects/{project['id']}",
        json={"name": "Manager Updated Project", "status": "active"},
        headers=manager_headers,
    )

    assert response.status_code == 200, response.text
    data = response.json()
    assert data["id"] == project["id"]
    assert data["name"] == "Manager Updated Project"
    assert data["status"] == "active"


def test_manager_can_update_task(client, monkeypatch, test_db):
    _, owner_headers, manager_headers = _setup_org_and_member(
        client, monkeypatch, test_db, "mgr_update_task", "manager"
    )
    _, task = _create_sample_project_and_task(client, owner_headers)

    response = client.patch(
        f"/api/v1/tasks/{task['id']}",
        json={"title": "Manager Updated Task", "status": "completed"},
        headers=manager_headers,
    )

    assert response.status_code == 200, response.text
    data = response.json()
    assert data["id"] == task["id"]
    assert data["title"] == "Manager Updated Task"
    assert data["status"] == "completed"


def test_manager_cannot_delete_project(client, monkeypatch, test_db):
    _, owner_headers, manager_headers = _setup_org_and_member(
        client, monkeypatch, test_db, "mgr_delete_proj", "manager"
    )
    project, task = _create_sample_project_and_task(client, owner_headers)

    response = client.delete(
        f"/api/v1/projects/{project['id']}",
        headers=manager_headers,
    )

    assert response.status_code == 403
    assert client.get(f"/api/v1/projects/{project['id']}", headers=owner_headers).status_code == 200
    assert client.get(f"/api/v1/tasks/{task['id']}", headers=owner_headers).status_code == 200


def test_manager_cannot_delete_task(client, monkeypatch, test_db):
    _, owner_headers, manager_headers = _setup_org_and_member(
        client, monkeypatch, test_db, "mgr_delete_task", "manager"
    )
    _, task = _create_sample_project_and_task(client, owner_headers)

    response = client.delete(
        f"/api/v1/tasks/{task['id']}",
        headers=manager_headers,
    )

    assert response.status_code == 403
    assert client.get(f"/api/v1/tasks/{task['id']}", headers=owner_headers).status_code == 200


# ---------------------------------------------------------------------------
# Staff Read Access RBAC Tests (GET allowed with 200)
# ---------------------------------------------------------------------------


def test_staff_can_list_projects(client, monkeypatch, test_db):
    _, owner_headers, staff_headers = _setup_org_and_member(
        client, monkeypatch, test_db, "staff_list_proj", "staff"
    )
    project, _ = _create_sample_project_and_task(
        client, owner_headers, project_name="Visible To Staff"
    )

    response = client.get("/api/v1/projects", headers=staff_headers)

    assert response.status_code == 200, response.text
    data = response.json()
    assert data["total"] == 1
    assert len(data["items"]) == 1
    assert data["items"][0]["id"] == project["id"]
    assert data["items"][0]["name"] == "Visible To Staff"


def test_staff_can_list_tasks(client, monkeypatch, test_db):
    _, owner_headers, staff_headers = _setup_org_and_member(
        client, monkeypatch, test_db, "staff_list_tasks", "staff"
    )
    _, task = _create_sample_project_and_task(
        client, owner_headers, task_title="Task Visible To Staff"
    )

    response = client.get("/api/v1/tasks", headers=staff_headers)

    assert response.status_code == 200, response.text
    data = response.json()
    assert data["total"] == 1
    assert len(data["items"]) == 1
    assert data["items"][0]["id"] == task["id"]
    assert data["items"][0]["title"] == "Task Visible To Staff"


def test_staff_can_get_project(client, monkeypatch, test_db):
    _, owner_headers, staff_headers = _setup_org_and_member(
        client, monkeypatch, test_db, "staff_get_proj", "staff"
    )
    project, _ = _create_sample_project_and_task(
        client, owner_headers, project_name="Staff Project Detail"
    )

    response = client.get(
        f"/api/v1/projects/{project['id']}",
        headers=staff_headers,
    )

    assert response.status_code == 200, response.text
    data = response.json()
    assert data["id"] == project["id"]
    assert data["name"] == "Staff Project Detail"


def test_staff_can_get_task(client, monkeypatch, test_db):
    _, owner_headers, staff_headers = _setup_org_and_member(
        client, monkeypatch, test_db, "staff_get_task", "staff"
    )
    _, task = _create_sample_project_and_task(client, owner_headers, task_title="Staff Task Detail")

    response = client.get(
        f"/api/v1/tasks/{task['id']}",
        headers=staff_headers,
    )

    assert response.status_code == 200, response.text
    data = response.json()
    assert data["id"] == task["id"]
    assert data["title"] == "Staff Task Detail"
