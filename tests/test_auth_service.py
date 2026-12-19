from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.services.auth_service as auth_service
from app.core.database import Base
from app.models import EmailVerificationToken, User
from app.services.auth_service import (
    authenticate_google_user,
    authenticate_user,
    register_user,
)
from app.services.email_verification_service import verify_email_token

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
def db():
    """Provide an isolated SQLite database session."""

    Base.metadata.create_all(bind=engine)
    session = TestingSessionLocal()

    try:
        yield session
    finally:
        session.close()
        Base.metadata.drop_all(bind=engine)


def test_register_user(db):
    user, token = register_user(
        db,
        "test@example.com",
        "StrongPass123!",
    )

    assert user.email == "test@example.com"
    assert user.password_hash != "StrongPass123!"
    assert user.is_email_verified is False
    assert token


def test_register_duplicate_email(db):
    register_user(db, "duplicate@example.com", "StrongPass123!")

    with pytest.raises(ValueError, match="already exists"):
        register_user(db, "duplicate@example.com", "AnotherPass123!")


def test_authenticate_user_success(db):
    _, verification_token = register_user(
        db,
        "login@example.com",
        "StrongPass123!",
    )

    verify_email_token(db, verification_token)

    user, token = authenticate_user(
        db,
        "login@example.com",
        "StrongPass123!",
    )

    assert user.email == "login@example.com"
    assert user.is_email_verified is True
    assert token


def test_authenticate_unverified_user(db):
    register_user(db, "unverified@example.com", "StrongPass123!")

    with pytest.raises(ValueError, match="verify your email"):
        authenticate_user(
            db,
            "unverified@example.com",
            "StrongPass123!",
        )


def test_authenticate_user_wrong_password(db):
    register_user(db, "wrong@example.com", "StrongPass123!")

    with pytest.raises(ValueError, match="Invalid email or password"):
        authenticate_user(db, "wrong@example.com", "WrongPassword123!")


def test_authenticate_nonexistent_user(db):
    with pytest.raises(ValueError, match="Invalid email or password"):
        authenticate_user(db, "missing@example.com", "StrongPass123!")


def test_authenticate_inactive_user(db):
    user, _ = register_user(
        db,
        "inactive@example.com",
        "StrongPass123!",
    )

    user.is_active = False
    db.commit()

    with pytest.raises(ValueError, match="inactive"):
        authenticate_user(db, "inactive@example.com", "StrongPass123!")


def test_google_user_registration(db, monkeypatch):
    monkeypatch.setattr(
        auth_service,
        "verify_google_id_token",
        lambda token: {
            "google_sub": "google-user-123",
            "email": "google@example.com",
            "is_email_verified": True,
        },
    )

    user, token = authenticate_google_user(db, "mock-google-token")

    assert user.email == "google@example.com"
    assert user.google_sub == "google-user-123"
    assert user.password_hash is None
    assert user.is_email_verified is True
    assert token


def test_existing_google_user_login(db, monkeypatch):
    monkeypatch.setattr(
        auth_service,
        "verify_google_id_token",
        lambda token: {
            "google_sub": "google-user-456",
            "email": "existing@example.com",
            "is_email_verified": True,
        },
    )

    first_user, _ = authenticate_google_user(db, "mock-google-token")
    second_user, token = authenticate_google_user(db, "mock-google-token")

    assert first_user.id == second_user.id
    assert token


def test_google_does_not_merge_existing_password_account(db, monkeypatch):
    register_user(db, "existing@example.com", "StrongPass123!")

    monkeypatch.setattr(
        auth_service,
        "verify_google_id_token",
        lambda token: {
            "google_sub": "new-google-user",
            "email": "existing@example.com",
            "is_email_verified": True,
        },
    )

    with pytest.raises(ValueError, match="already exists"):
        authenticate_google_user(db, "mock-google-token")

    user = db.scalar(select(User).where(User.email == "existing@example.com"))

    assert user is not None
    assert user.google_sub is None


def test_verify_email_invalid_token(db):
    with pytest.raises(ValueError, match="Invalid or expired"):
        verify_email_token(db, "invalid-token")


def test_verify_email_expired_token(db):
    user, token = register_user(
        db,
        "expired@example.com",
        "StrongPass123!",
    )

    verification_record = db.scalar(
        select(EmailVerificationToken).where(EmailVerificationToken.user_id == user.id)
    )

    verification_record.expires_at = datetime.now(UTC) - timedelta(minutes=1)
    db.commit()

    with pytest.raises(ValueError, match="Invalid or expired"):
        verify_email_token(db, token)

    assert user.is_email_verified is False
