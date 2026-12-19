from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.main import app

TEST_DATABASE_URL = "sqlite://"

engine = create_engine(
    TEST_DATABASE_URL,
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)

TestingSessionLocal = sessionmaker(
    bind=engine,
    autoflush=False,
    autocommit=False,
    expire_on_commit=False,
)


@pytest.fixture
def client():
    """Provide an isolated test database and API client."""

    Base.metadata.create_all(bind=engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db

    with TestClient(app) as test_client:
        yield test_client

    app.dependency_overrides.clear()
    Base.metadata.drop_all(bind=engine)


def test_create_organization(client):
    response = client.post(
        "/api/v1/organizations",
        json={
            "name": "Test Retail Store",
            "email": "test@example.com",
            "phone": "9876543210",
            "business_type": "Retail",
        },
    )

    assert response.status_code == 201

    data = response.json()
    assert data["name"] == "Test Retail Store"
    assert data["email"] == "test@example.com"
    assert data["phone"] == "9876543210"
    assert data["is_active"] is True
    assert "id" in data


def test_create_duplicate_organization_email(client):
    payload = {
        "name": "First Store",
        "email": "duplicate@example.com",
    }

    first_response = client.post("/api/v1/organizations", json=payload)
    second_response = client.post(
        "/api/v1/organizations",
        json={**payload, "name": "Second Store"},
    )

    assert first_response.status_code == 201
    assert second_response.status_code == 409


def test_list_organizations(client):
    for index in range(3):
        client.post(
            "/api/v1/organizations",
            json={
                "name": f"Store {index}",
                "email": f"store{index}@example.com",
            },
        )

    response = client.get("/api/v1/organizations")

    assert response.status_code == 200
    assert response.json()["total"] == 3
    assert len(response.json()["items"]) == 3


def test_get_organization(client):
    create_response = client.post(
        "/api/v1/organizations",
        json={
            "name": "Find Store",
            "email": "find@example.com",
        },
    )

    organization_id = create_response.json()["id"]

    response = client.get(f"/api/v1/organizations/{organization_id}")

    assert response.status_code == 200
    assert response.json()["name"] == "Find Store"


def test_get_nonexistent_organization(client):
    response = client.get(f"/api/v1/organizations/{uuid4()}")

    assert response.status_code == 404


def test_update_organization(client):
    create_response = client.post(
        "/api/v1/organizations",
        json={
            "name": "Original Store",
            "email": "original@example.com",
        },
    )

    organization_id = create_response.json()["id"]

    response = client.patch(
        f"/api/v1/organizations/{organization_id}",
        json={"name": "Updated Store"},
    )

    assert response.status_code == 200
    assert response.json()["name"] == "Updated Store"
    assert response.json()["email"] == "original@example.com"


def test_update_with_duplicate_email(client):
    client.post(
        "/api/v1/organizations",
        json={
            "name": "First Store",
            "email": "first@example.com",
        },
    )

    second = client.post(
        "/api/v1/organizations",
        json={
            "name": "Second Store",
            "email": "second@example.com",
        },
    )

    response = client.patch(
        f"/api/v1/organizations/{second.json()['id']}",
        json={"email": "first@example.com"},
    )

    assert response.status_code == 409


def test_update_with_empty_payload(client):
    created = client.post(
        "/api/v1/organizations",
        json={
            "name": "Empty Update Store",
            "email": "empty@example.com",
        },
    )

    response = client.patch(
        f"/api/v1/organizations/{created.json()['id']}",
        json={},
    )

    assert response.status_code == 400


def test_delete_organization_soft_delete(client):
    created = client.post(
        "/api/v1/organizations",
        json={
            "name": "Delete Store",
            "email": "delete@example.com",
        },
    )

    organization_id = created.json()["id"]

    delete_response = client.delete(f"/api/v1/organizations/{organization_id}")

    assert delete_response.status_code == 204

    get_response = client.get(f"/api/v1/organizations/{organization_id}")

    assert get_response.status_code == 404


def test_invalid_organization_email(client):
    response = client.post(
        "/api/v1/organizations",
        json={
            "name": "Invalid Store",
            "email": "not-an-email",
        },
    )

    assert response.status_code == 422


def test_invalid_organization_uuid(client):
    response = client.get("/api/v1/organizations/not-a-uuid")

    assert response.status_code == 422
