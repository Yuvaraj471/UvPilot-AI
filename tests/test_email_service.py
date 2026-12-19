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
