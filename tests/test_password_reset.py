import hashlib
from datetime import UTC, datetime, timedelta
from unittest.mock import Mock, patch
from uuid import uuid4

import jwt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.jwt import create_access_token, decode_access_token
from app.core.redis_clients import set_rate_limit_redis_override
from app.core.security import hash_password, verify_password
from app.main import app
from app.models.password_reset_token import PasswordResetToken
from app.models.user import User
from app.services import auth_service, email_service, password_reset_service


@pytest.fixture
def test_db():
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

    session_factory = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )
    Base.metadata.create_all(bind=engine)
    yield session_factory
    Base.metadata.drop_all(bind=engine)
    engine.dispose()


@pytest.fixture
def client(test_db):
    def override_get_db():
        db = test_db()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as tc:
        yield tc
    app.dependency_overrides.clear()


def _create_user(db, *, email=None, password="OldPassword123!", is_active=True, google_sub=None):
    user = User(
        email=email or f"user-{uuid4().hex[:8]}@example.com",
        password_hash=hash_password(password) if password is not None else None,
        google_sub=google_sub,
        is_active=is_active,
        is_email_verified=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def test_jwt_includes_token_version_and_rejects_legacy_tokens_without_tv():
    uid = uuid4()
    tok = create_access_token(uid, token_version=3)
    payload = decode_access_token(tok)
    assert payload["sub"] == str(uid)
    assert payload["tv"] == 3

    # Pre-upgrade JWT missing tv claim must be rejected.
    legacy = jwt.encode(
        {
            "sub": str(uid),
            "iat": datetime.now(UTC),
            "exp": datetime.now(UTC) + timedelta(minutes=15),
            "type": "access",
        },
        settings.SECRET_KEY.get_secret_value(),
        algorithm=settings.ALGORITHM,
    )
    with pytest.raises(jwt.InvalidTokenError):
        decode_access_token(legacy)

    with pytest.raises(ValueError, match="token_version"):
        create_access_token(uid, token_version=True)  # type: ignore[arg-type]

    with pytest.raises(ValueError, match="token_version"):
        create_access_token(uid, token_version=-1)


def test_google_login_issues_token_with_current_token_version(test_db, monkeypatch):
    db = test_db()
    try:
        user = _create_user(db, password=None, google_sub="g-sub-123")
        user.token_version = 4
        db.commit()

        monkeypatch.setattr(
            auth_service,
            "verify_google_id_token",
            lambda _tok: {"google_sub": "g-sub-123", "email": user.email},
        )
        _, access_token = auth_service.authenticate_google_user(db, "fake-google-id-token")
        assert decode_access_token(access_token)["tv"] == 4
    finally:
        db.close()


def test_create_password_reset_token_hashes_replaces_and_respects_cooldown(test_db):
    db = test_db()
    try:
        user = _create_user(db)
        google_user = _create_user(db, password=None, google_sub="google-only-1")
        inactive_user = _create_user(db, is_active=False)
        t0 = datetime(2026, 12, 29, 12, 0, 0, tzinfo=UTC)

        # Ineligible accounts return None.
        assert password_reset_service.create_password_reset_token(db, "missing@example.com") is None
        assert password_reset_service.create_password_reset_token(db, google_user.email) is None
        assert password_reset_service.create_password_reset_token(db, inactive_user.email) is None

        # Eligible account gets hashed token (raw never stored).
        issued_1 = password_reset_service.create_password_reset_token(db, user.email, now=t0)
        assert issued_1 is not None
        _, raw_1 = issued_1
        stored_1 = db.scalar(
            select(PasswordResetToken).where(PasswordResetToken.user_id == user.id)
        )
        assert stored_1 is not None
        assert stored_1.token_hash != raw_1
        assert stored_1.token_hash == hashlib.sha256(raw_1.encode("utf-8")).hexdigest()

        # Cooldown blocks repeat issuance within 60s.
        assert (
            password_reset_service.create_password_reset_token(
                db, user.email, now=t0 + timedelta(seconds=30)
            )
            is None
        )

        # After cooldown, issuing replaces the prior token record (1 active per user).
        issued_2 = password_reset_service.create_password_reset_token(
            db, user.email, now=t0 + timedelta(seconds=61)
        )
        assert issued_2 is not None
        _, raw_2 = issued_2
        assert raw_2 != raw_1
        all_rows = list(
            db.scalars(select(PasswordResetToken).where(PasswordResetToken.user_id == user.id))
        )
        assert len(all_rows) == 1
        assert all_rows[0].token_hash == hashlib.sha256(raw_2.encode("utf-8")).hexdigest()
    finally:
        db.close()


def test_forgot_and_reset_password_full_flow_revokes_existing_jwts(
    client,
    test_db,
    monkeypatch,
    caplog,
):
    db = test_db()
    sent_emails: list[tuple[str, str]] = []
    try:
        user = _create_user(db, email="recover@example.com", password="OldPassword123!")
        google_user = _create_user(db, email="gonly@example.com", password=None, google_sub="gs-9")
        user_email = user.email
        google_email = google_user.email
    finally:
        db.close()

    monkeypatch.setattr(
        "app.api.v1.auth.send_password_reset_email",
        lambda to_email, token: sent_emails.append((to_email, token)),
    )

    # 1. Login before reset -> valid JWT with tv=0.
    login_before = client.post(
        "/api/v1/auth/login",
        json={"email": user_email, "password": "OldPassword123!"},
    )
    assert login_before.status_code == 200
    old_token = login_before.json()["access_token"]
    assert (
        client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {old_token}"},
        ).status_code
        == 200
    )

    # 2. Generic identical response across eligible, unknown, and Google-only accounts.
    with caplog.at_level("INFO", logger="app.api.v1.auth"):
        r_ok = client.post("/api/v1/auth/forgot-password", json={"email": user_email})
        r_missing = client.post("/api/v1/auth/forgot-password", json={"email": "nope@example.com"})
        r_google = client.post("/api/v1/auth/forgot-password", json={"email": google_email})

    assert r_ok.status_code == 200
    assert r_ok.json() == r_missing.json() == r_google.json()
    assert len(sent_emails) == 1
    assert sent_emails[0][0] == user_email
    raw_reset_token = sent_emails[0][1]
    assert user_email not in caplog.text
    assert raw_reset_token not in caplog.text

    # 3. Reset password succeeds and invalidates old JWT immediately.
    reset_resp = client.post(
        "/api/v1/auth/reset-password",
        json={"token": raw_reset_token, "new_password": "NewStrongPassword456!"},
    )
    assert reset_resp.status_code == 200
    assert "access_token" not in reset_resp.json()

    assert (
        client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {old_token}"},
        ).status_code
        == 401
    )

    # 4. Replay of consumed token rejected with 400.
    replay_resp = client.post(
        "/api/v1/auth/reset-password",
        json={"token": raw_reset_token, "new_password": "AnotherPassword789!"},
    )
    assert replay_resp.status_code == 400

    # 5. Old password rejected, new password works with incremented tv=1.
    assert (
        client.post(
            "/api/v1/auth/login",
            json={"email": user_email, "password": "OldPassword123!"},
        ).status_code
        == 401
    )
    login_after = client.post(
        "/api/v1/auth/login",
        json={"email": user_email, "password": "NewStrongPassword456!"},
    )
    assert login_after.status_code == 200
    new_token = login_after.json()["access_token"]
    assert decode_access_token(new_token)["tv"] == 1
    assert (
        client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {new_token}"},
        ).status_code
        == 200
    )

    # Confirm hash persisted cleanly.
    verify_db = test_db()
    try:
        reloaded = verify_db.scalar(select(User).where(User.email == user_email))
        assert reloaded is not None
        assert reloaded.token_version == 1
        assert verify_password("NewStrongPassword456!", reloaded.password_hash)
    finally:
        verify_db.close()


def test_forgot_password_swallows_smtp_errors_and_reset_rejects_expired_token(
    client,
    test_db,
    monkeypatch,
):
    db = test_db()
    try:
        user = _create_user(db, email="smtpfail@example.com")
        t0 = datetime.now(UTC) - timedelta(minutes=31)
        issued = password_reset_service.create_password_reset_token(db, user.email, now=t0)
        assert issued is not None
        _, expired_token = issued
        user_email = user.email
    finally:
        db.close()

    monkeypatch.setattr(
        "app.api.v1.auth.send_password_reset_email",
        Mock(side_effect=RuntimeError("smtp secret password failed")),
    )
    resp = client.post("/api/v1/auth/forgot-password", json={"email": user_email})
    assert resp.status_code == 200

    exp_resp = client.post(
        "/api/v1/auth/reset-password",
        json={"token": expired_token, "new_password": "ValidNewPassword123!"},
    )
    assert exp_resp.status_code == 400


def test_forgot_and_reset_enforce_rate_limits_and_fail_closed_503(client, monkeypatch):
    failing = Mock()
    failing.eval.side_effect = OSError("redis unavailable")
    set_rate_limit_redis_override(failing)
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", True)
    try:
        assert (
            client.post(
                "/api/v1/auth/forgot-password",
                json={"email": "x@example.com"},
            ).status_code
            == 503
        )
        assert (
            client.post(
                "/api/v1/auth/reset-password",
                json={"token": "tok", "new_password": "ValidNewPassword123!"},
            ).status_code
            == 503
        )
    finally:
        set_rate_limit_redis_override(None)


def test_send_password_reset_email_formats_link_and_content(monkeypatch):
    monkeypatch.setattr(settings, "SMTP_USERNAME", "sender@example.com")
    monkeypatch.setattr(
        settings,
        "SMTP_PASSWORD",
        Mock(get_secret_value=lambda: "app-password"),
    )
    monkeypatch.setattr(settings, "SMTP_FROM_EMAIL", "sender@example.com")
    monkeypatch.setattr(settings, "FRONTEND_URL", "https://app.example.com")

    with patch.object(email_service, "_send_email") as send_mock:
        email_service.send_password_reset_email("alice@example.com", "abc+def/123")

    send_mock.assert_called_once()
    msg = send_mock.call_args.args[0]
    assert msg["To"] == "alice@example.com"
    assert msg["Subject"] == "Reset your UvPilot-AI password"
    body = msg.get_body(preferencelist=("plain",)).get_content()
    assert "https://app.example.com/reset-password?token=abc%2Bdef%2F123" in body
    assert "30 minutes" in body
