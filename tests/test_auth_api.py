import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models
import app.services.auth_service as auth_service
from app.core.config import settings
from app.core.database import Base, get_db
from app.main import app


@pytest.fixture
def client():
    """Create an isolated test client with an in-memory SQLite database."""

    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    TestingSessionLocal = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
    )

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
    engine.dispose()


def test_register_user_api(client):
    response = client.post(
        "/api/v1/auth/register",
        json={
            "email": "newuser@example.com",
            "password": "StrongPass123!",
        },
    )

    assert response.status_code == 201
    assert "access_token" in response.json()
    assert response.json()["token_type"] == "bearer"


def test_register_duplicate_email_api(client):
    payload = {
        "email": "duplicate@example.com",
        "password": "StrongPass123!",
    }

    first_response = client.post(
        "/api/v1/auth/register",
        json=payload,
    )

    second_response = client.post(
        "/api/v1/auth/register",
        json=payload,
    )

    assert first_response.status_code == 201
    assert second_response.status_code == 409


def test_login_user_api(client):
    registration = client.post(
        "/api/v1/auth/register",
        json={
            "email": "login@example.com",
            "password": "StrongPass123!",
        },
    )

    assert registration.status_code == 201

    response = client.post(
        "/api/v1/auth/login",
        json={
            "email": "login@example.com",
            "password": "StrongPass123!",
        },
    )

    assert response.status_code == 200
    assert "access_token" in response.json()


def test_login_wrong_password_api(client):
    client.post(
        "/api/v1/auth/register",
        json={
            "email": "wrongpass@example.com",
            "password": "StrongPass123!",
        },
    )

    response = client.post(
        "/api/v1/auth/login",
        json={
            "email": "wrongpass@example.com",
            "password": "WrongPassword123!",
        },
    )

    assert response.status_code == 401


def test_get_current_user_api(client):
    registration = client.post(
        "/api/v1/auth/register",
        json={
            "email": "profile@example.com",
            "password": "StrongPass123!",
        },
    )

    token = registration.json()["access_token"]

    response = client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 200
    assert response.json()["email"] == "profile@example.com"
    assert "password_hash" not in response.json()
    assert "google_sub" not in response.json()


def test_get_current_user_invalid_token_api(client):
    response = client.get(
        "/api/v1/auth/me",
        headers={"Authorization": "Bearer invalid-token"},
    )

    assert response.status_code == 401


def test_google_sign_in_api(client, monkeypatch):
    monkeypatch.setattr(
        settings,
        "GOOGLE_CLIENT_ID",
        "test-google-client-id",
    )

    monkeypatch.setattr(
        auth_service,
        "verify_google_id_token",
        lambda token: {
            "google_sub": "google-test-sub-123",
            "email": "googleuser@example.com",
            "is_email_verified": True,
        },
    )

    response = client.post(
        "/api/v1/auth/google",
        json={"id_token": "mock-google-id-token"},
    )

    assert response.status_code == 200
    assert "access_token" in response.json()
    assert response.json()["token_type"] == "bearer"
