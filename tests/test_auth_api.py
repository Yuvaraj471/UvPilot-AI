import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.api.v1.auth as auth_api
import app.models
import app.services.auth_service as auth_service
from app.core.config import settings
from app.core.database import Base, get_db
from app.main import app


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(
        auth_api,
        "send_verification_email",
        lambda to_email, token: None,
    )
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


def register_user_and_capture_token(client, monkeypatch, email):
    """Register a user and capture the verification token for testing."""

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

    response = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": "StrongPass123!",
        },
    )

    return response, captured.get("token")


def test_register_user_api(client):
    response = client.post(
        "/api/v1/auth/register",
        json={
            "email": "newuser@example.com",
            "password": "StrongPass123!",
        },
    )

    assert response.status_code == 201
    assert response.json()["verification_required"] is True
    assert response.json()["email"] == "newuser@example.com"
    assert "access_token" not in response.json()
    assert "token" not in response.json()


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


def test_login_user_api(client, monkeypatch):
    registration, verification_token = register_user_and_capture_token(
        client,
        monkeypatch,
        "login@example.com",
    )

    assert registration.status_code == 201
    assert verification_token

    verification = client.post(
        "/api/v1/auth/verify-email",
        json={"token": verification_token},
    )

    assert verification.status_code == 200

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


def test_get_current_user_api(client, monkeypatch):
    registration, verification_token = register_user_and_capture_token(
        client,
        monkeypatch,
        "profile@example.com",
    )

    assert registration.status_code == 201

    client.post(
        "/api/v1/auth/verify-email",
        json={"token": verification_token},
    )

    login = client.post(
        "/api/v1/auth/login",
        json={
            "email": "profile@example.com",
            "password": "StrongPass123!",
        },
    )

    token = login.json()["access_token"]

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


def test_verify_email_token_cannot_be_reused(client, monkeypatch):
    _, verification_token = register_user_and_capture_token(
        client,
        monkeypatch,
        "verify@example.com",
    )

    first_response = client.post(
        "/api/v1/auth/verify-email",
        json={"token": verification_token},
    )

    second_response = client.post(
        "/api/v1/auth/verify-email",
        json={"token": verification_token},
    )

    assert first_response.status_code == 200
    assert second_response.status_code == 400


def test_register_sends_verification_email(client, monkeypatch):
    captured = {}

    def mock_send_email(to_email, token):
        captured["email"] = to_email
        captured["token"] = token

    monkeypatch.setattr(
        auth_api,
        "send_verification_email",
        mock_send_email,
    )

    response = client.post(
        "/api/v1/auth/register",
        json={
            "email": "delivery@example.com",
            "password": "StrongPass123!",
        },
    )

    assert response.status_code == 201
    assert captured["email"] == "delivery@example.com"
    assert captured["token"]
    assert captured["token"] not in response.text
    assert "token" not in response.json()


def test_register_email_delivery_failure(client, monkeypatch):
    def mock_send_email(to_email, token):
        raise RuntimeError("SMTP delivery failed")

    monkeypatch.setattr(
        auth_api,
        "send_verification_email",
        mock_send_email,
    )

    response = client.post(
        "/api/v1/auth/register",
        json={
            "email": "delivery-failure@example.com",
            "password": "StrongPass123!",
        },
    )

    assert response.status_code == 503
    assert "could not be sent" in response.json()["detail"]


def test_resend_verification_unknown_email(client):
    response = client.post(
        "/api/v1/auth/resend-verification",
        json={"email": "unknown@example.com"},
    )

    assert response.status_code == 200
    assert "If an eligible account exists" in response.json()["message"]


def test_resend_verification_already_verified_user(client, monkeypatch):
    _, verification_token = register_user_and_capture_token(
        client,
        monkeypatch,
        "verified@example.com",
    )

    verification = client.post(
        "/api/v1/auth/verify-email",
        json={"token": verification_token},
    )

    assert verification.status_code == 200

    response = client.post(
        "/api/v1/auth/resend-verification",
        json={"email": "verified@example.com"},
    )

    assert response.status_code == 200
    assert "If an eligible account exists" in response.json()["message"]


def test_resend_verification_respects_cooldown(client, monkeypatch):
    _, verification_token = register_user_and_capture_token(
        client,
        monkeypatch,
        "cooldown@example.com",
    )

    captured = {}

    def mock_send_email(to_email, token):
        captured["email"] = to_email
        captured["token"] = token

    monkeypatch.setattr(
        auth_api,
        "send_verification_email",
        mock_send_email,
    )

    response = client.post(
        "/api/v1/auth/resend-verification",
        json={"email": "cooldown@example.com"},
    )

    assert response.status_code == 200
    assert captured == {}


def test_resend_verification_sends_new_token(client, monkeypatch):
    _, original_token = register_user_and_capture_token(
        client,
        monkeypatch,
        "resend@example.com",
    )

    monkeypatch.setattr(
        auth_api,
        "RESEND_VERIFICATION_COOLDOWN_SECONDS",
        0,
    )

    captured = {}

    def mock_send_email(to_email, token):
        captured["email"] = to_email
        captured["token"] = token

    monkeypatch.setattr(
        auth_api,
        "send_verification_email",
        mock_send_email,
    )

    response = client.post(
        "/api/v1/auth/resend-verification",
        json={"email": "resend@example.com"},
    )

    assert response.status_code == 200
    assert captured["email"] == "resend@example.com"
    assert captured["token"]
    assert captured["token"] != original_token

    old_token_response = client.post(
        "/api/v1/auth/verify-email",
        json={"token": original_token},
    )

    new_token_response = client.post(
        "/api/v1/auth/verify-email",
        json={"token": captured["token"]},
    )

    assert old_token_response.status_code == 400
    assert new_token_response.status_code == 200
