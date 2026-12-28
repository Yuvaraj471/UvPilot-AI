from email.message import EmailMessage
from unittest.mock import MagicMock

import pytest
from pydantic import SecretStr

import app.services.email_service as email_service


@pytest.fixture
def smtp_config(monkeypatch):
    monkeypatch.setattr(email_service.settings, "SMTP_HOST", "smtp.gmail.com")
    monkeypatch.setattr(email_service.settings, "SMTP_PORT", 587)
    monkeypatch.setattr(email_service.settings, "SMTP_USERNAME", "test@gmail.com")
    monkeypatch.setattr(
        email_service.settings,
        "SMTP_PASSWORD",
        SecretStr("test-app-password"),
    )
    monkeypatch.setattr(
        email_service.settings,
        "SMTP_FROM_EMAIL",
        "test@gmail.com",
    )
    monkeypatch.setattr(email_service.settings, "SMTP_FROM_NAME", "UvPilot-AI")
    monkeypatch.setattr(email_service.settings, "SMTP_USE_TLS", True)
    monkeypatch.setattr(
        email_service.settings,
        "FRONTEND_URL",
        "http://localhost:3000",
    )


def test_send_verification_email_success(smtp_config, monkeypatch):
    mock_server = MagicMock()
    mock_smtp = MagicMock()
    mock_smtp.return_value.__enter__.return_value = mock_server

    monkeypatch.setattr(email_service.smtplib, "SMTP", mock_smtp)

    email_service.send_verification_email(
        "user@example.com",
        "test-verification-token",
    )

    mock_smtp.assert_called_once_with(
        "smtp.gmail.com",
        587,
        timeout=15,
    )
    mock_server.ehlo.assert_called()
    mock_server.starttls.assert_called_once()
    mock_server.login.assert_called_once_with(
        "test@gmail.com",
        "test-app-password",
    )
    mock_server.send_message.assert_called_once()

    sent_message = mock_server.send_message.call_args.args[0]

    assert isinstance(sent_message, EmailMessage)
    assert sent_message["To"] == "user@example.com"
    assert sent_message["Subject"] == "Verify your UvPilot-AI account"
    assert (
        "test-verification-token" in sent_message.get_body(preferencelist=("plain",)).get_content()
    )
    assert "Verify Email Address" in sent_message.get_body(preferencelist=("html",)).get_content()


def test_send_verification_email_without_tls(smtp_config, monkeypatch):
    monkeypatch.setattr(email_service.settings, "SMTP_USE_TLS", False)

    mock_server = MagicMock()
    mock_smtp = MagicMock()
    mock_smtp.return_value.__enter__.return_value = mock_server

    monkeypatch.setattr(email_service.smtplib, "SMTP", mock_smtp)

    email_service.send_verification_email(
        "user@example.com",
        "test-token",
    )

    mock_server.starttls.assert_not_called()
    mock_server.login.assert_called_once()
    mock_server.send_message.assert_called_once()


def test_send_verification_email_missing_configuration(
    smtp_config,
    monkeypatch,
):
    monkeypatch.setattr(email_service.settings, "SMTP_USERNAME", None)

    with pytest.raises(
        RuntimeError,
        match="Email SMTP configuration is incomplete",
    ):
        email_service.send_verification_email(
            "user@example.com",
            "test-token",
        )


def test_send_verification_email_uses_encoded_token(
    smtp_config,
    monkeypatch,
):
    mock_server = MagicMock()
    mock_smtp = MagicMock()
    mock_smtp.return_value.__enter__.return_value = mock_server

    monkeypatch.setattr(email_service.smtplib, "SMTP", mock_smtp)

    email_service.send_verification_email(
        "user@example.com",
        "token with special&characters",
    )

    sent_message = mock_server.send_message.call_args.args[0]
    plain_content = sent_message.get_body(preferencelist=("plain",)).get_content()

    assert "token+with+special%26characters" in plain_content


def test_send_organization_invitation_email_success(
    smtp_config,
    monkeypatch,
):
    mock_server = MagicMock()
    mock_smtp = MagicMock()
    mock_smtp.return_value.__enter__.return_value = mock_server

    monkeypatch.setattr(email_service.smtplib, "SMTP", mock_smtp)

    email_service.send_organization_invitation_email(
        to_email="member@example.com",
        token="test-invitation-token",
        organization_name="Test Store",
        role="manager",
    )

    mock_server.send_message.assert_called_once()

    sent_message = mock_server.send_message.call_args.args[0]

    assert sent_message["To"] == "member@example.com"
    assert "Test Store" in sent_message["Subject"]

    plain_content = sent_message.get_body(preferencelist=("plain",)).get_content()

    html_content = sent_message.get_body(preferencelist=("html",)).get_content()

    assert "Test Store" in plain_content
    assert "manager" in plain_content
    assert "test-invitation-token" in plain_content
    assert "Test Store" in html_content
    assert "manager" in html_content


def test_send_organization_invitation_email_uses_encoded_token(
    smtp_config,
    monkeypatch,
):
    mock_server = MagicMock()
    mock_smtp = MagicMock()
    mock_smtp.return_value.__enter__.return_value = mock_server

    monkeypatch.setattr(email_service.smtplib, "SMTP", mock_smtp)

    email_service.send_organization_invitation_email(
        to_email="member@example.com",
        token="token with special&characters",
        organization_name="Test Store",
        role="staff",
    )

    sent_message = mock_server.send_message.call_args.args[0]
    plain_content = sent_message.get_body(preferencelist=("plain",)).get_content()

    assert "token+with+special%26characters" in plain_content


def test_send_organization_invitation_email_uses_accept_invite_route_and_frontend_url(
    smtp_config,
    monkeypatch,
):
    monkeypatch.setattr(
        email_service.settings,
        "FRONTEND_URL",
        "https://app.example.com/",
    )

    mock_server = MagicMock()
    mock_smtp = MagicMock()
    mock_smtp.return_value.__enter__.return_value = mock_server

    monkeypatch.setattr(email_service.smtplib, "SMTP", mock_smtp)

    email_service.send_organization_invitation_email(
        to_email="member@example.com",
        token="sample token&value",
        organization_name="Test Store",
        role="staff",
    )

    sent_message = mock_server.send_message.call_args.args[0]
    plain_content = sent_message.get_body(preferencelist=("plain",)).get_content()
    html_content = sent_message.get_body(preferencelist=("html",)).get_content()
    expected_url = "https://app.example.com/accept-invite?token=sample+token%26value"

    assert expected_url in plain_content
    assert f'href="{expected_url}"' in html_content
    assert "/accept-invitation" not in plain_content
    assert "/accept-invitation" not in html_content


def test_send_organization_invitation_email_missing_configuration(
    smtp_config,
    monkeypatch,
):
    monkeypatch.setattr(
        email_service.settings,
        "SMTP_USERNAME",
        None,
    )

    with pytest.raises(
        RuntimeError,
        match="Email SMTP configuration is incomplete",
    ):
        email_service.send_organization_invitation_email(
            to_email="member@example.com",
            token="test-token",
            organization_name="Test Store",
            role="staff",
        )


def test_send_organization_invitation_email_uses_configured_expiry(
    smtp_config,
    monkeypatch,
):
    monkeypatch.setattr(
        email_service.settings,
        "INVITATION_EXPIRE_HOURS",
        48,
    )

    mock_server = MagicMock()
    mock_smtp = MagicMock()
    mock_smtp.return_value.__enter__.return_value = mock_server

    monkeypatch.setattr(email_service.smtplib, "SMTP", mock_smtp)

    email_service.send_organization_invitation_email(
        to_email="member@example.com",
        token="test-token",
        organization_name="Test Store",
        role="staff",
    )

    sent_message = mock_server.send_message.call_args.args[0]
    plain_content = sent_message.get_body(preferencelist=("plain",)).get_content()

    assert "48 hours" in plain_content


def test_send_organization_invitation_email_smtp_failure(
    smtp_config,
    monkeypatch,
):
    mock_server = MagicMock()
    mock_server.send_message.side_effect = email_service.smtplib.SMTPException(
        "SMTP delivery failed"
    )

    mock_smtp = MagicMock()
    mock_smtp.return_value.__enter__.return_value = mock_server

    monkeypatch.setattr(email_service.smtplib, "SMTP", mock_smtp)

    with pytest.raises(
        email_service.smtplib.SMTPException,
        match="SMTP delivery failed",
    ):
        email_service.send_organization_invitation_email(
            to_email="member@example.com",
            token="test-token",
            organization_name="Test Store",
            role="staff",
        )


def test_organization_invitation_email_escapes_html(
    smtp_config,
    monkeypatch,
):
    captured_messages = []

    class MockSMTP:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def ehlo(self):
            pass

        def starttls(self, context=None):
            pass

        def login(self, *args):
            pass

        def send_message(self, message):
            captured_messages.append(message)

    monkeypatch.setattr(
        email_service.smtplib,
        "SMTP",
        MockSMTP,
    )

    email_service.send_organization_invitation_email(
        to_email="member@example.com",
        token="test-token",
        organization_name="<script>alert('xss')</script>",
        role="<b>admin</b>",
    )

    html_body = captured_messages[0].get_body(preferencelist=("html",)).get_content()

    assert "<script>" not in html_body
    assert "&lt;script&gt;" in html_body
    assert "<b>admin</b>" not in html_body
    assert "&lt;b&gt;admin&lt;/b&gt;" in html_body
