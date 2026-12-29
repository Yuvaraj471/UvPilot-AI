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


def test_send_automation_notification_email_success(smtp_config, monkeypatch):
    mock_server = MagicMock()
    mock_smtp = MagicMock()
    mock_smtp.return_value.__enter__.return_value = mock_server

    monkeypatch.setattr(email_service.smtplib, "SMTP", mock_smtp)

    returned_id = email_service.send_automation_notification_email(
        to_email="owner@example.com",
        subject="Weekly summary",
        message="Line one\nLine two",
        organization_name="Test Retail",
        message_id="<uvpilot-exec-12345@example.com>",
    )

    assert returned_id == "<uvpilot-exec-12345@example.com>"
    mock_smtp.assert_called_once_with("smtp.gmail.com", 587, timeout=15)
    mock_server.ehlo.assert_called()
    mock_server.starttls.assert_called_once()
    mock_server.login.assert_called_once_with("test@gmail.com", "test-app-password")
    mock_server.send_message.assert_called_once()

    sent_message = mock_server.send_message.call_args.args[0]
    assert isinstance(sent_message, EmailMessage)
    assert sent_message["To"] == "owner@example.com"
    assert sent_message["From"] == "UvPilot-AI <test@gmail.com>"
    assert sent_message["Subject"] == "Weekly summary"
    assert sent_message["Message-ID"] == "<uvpilot-exec-12345@example.com>"

    plain_body = sent_message.get_body(preferencelist=("plain",)).get_content()
    html_body = sent_message.get_body(preferencelist=("html",)).get_content()

    assert "Line one\nLine two" in plain_body
    assert "Test Retail" in plain_body
    assert "Line one<br>\nLine two" in html_body
    assert "Test Retail" in html_body


def test_send_automation_notification_email_generates_message_id_when_omitted(
    smtp_config,
    monkeypatch,
):
    mock_server = MagicMock()
    mock_smtp = MagicMock()
    mock_smtp.return_value.__enter__.return_value = mock_server
    monkeypatch.setattr(email_service.smtplib, "SMTP", mock_smtp)

    returned_id = email_service.send_automation_notification_email(
        to_email="owner@example.com",
        subject="Daily check",
        message="Everything looks good.",
        organization_name="Test Retail",
    )

    sent_message = mock_server.send_message.call_args.args[0]
    assert returned_id.startswith("<uvpilot-")
    assert returned_id.endswith("@gmail.com>")
    assert sent_message["Message-ID"] == returned_id


def test_send_automation_notification_email_escapes_html_before_newlines(
    smtp_config,
    monkeypatch,
):
    mock_server = MagicMock()
    mock_smtp = MagicMock()
    mock_smtp.return_value.__enter__.return_value = mock_server
    monkeypatch.setattr(email_service.smtplib, "SMTP", mock_smtp)

    email_service.send_automation_notification_email(
        to_email="owner@example.com",
        subject="Alert <script>alert(1)</script>",
        message='<script>alert("xss")</script>\nLiteral <br> tag\r\nThird line',
        organization_name="<img src=x onerror=alert(1)>",
    )

    sent_message = mock_server.send_message.call_args.args[0]
    html_body = sent_message.get_body(preferencelist=("html",)).get_content()

    assert "<script>" not in html_body
    assert "<img " not in html_body
    assert "&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;<br>\n" in html_body
    assert "Literal &lt;br&gt; tag<br>\nThird line" in html_body
    assert "&lt;img src=x onerror=alert(1)&gt;" in html_body
    assert "Alert &lt;script&gt;alert(1)&lt;/script&gt;" in html_body


def test_send_automation_notification_email_without_tls(smtp_config, monkeypatch):
    monkeypatch.setattr(email_service.settings, "SMTP_USE_TLS", False)

    mock_server = MagicMock()
    mock_smtp = MagicMock()
    mock_smtp.return_value.__enter__.return_value = mock_server
    monkeypatch.setattr(email_service.smtplib, "SMTP", mock_smtp)

    email_service.send_automation_notification_email(
        to_email="owner@example.com",
        subject="No TLS test",
        message="Plain message.",
        organization_name="Test Retail",
    )

    mock_server.starttls.assert_not_called()
    mock_server.login.assert_called_once()
    mock_server.send_message.assert_called_once()


def test_send_automation_notification_email_missing_configuration(
    smtp_config,
    monkeypatch,
):
    monkeypatch.setattr(email_service.settings, "SMTP_PASSWORD", None)
    mock_smtp = MagicMock(side_effect=AssertionError("SMTP must not be called"))
    monkeypatch.setattr(email_service.smtplib, "SMTP", mock_smtp)

    with pytest.raises(RuntimeError, match="Email SMTP configuration is incomplete"):
        email_service.send_automation_notification_email(
            to_email="owner@example.com",
            subject="Subject",
            message="Body",
            organization_name="Test Retail",
        )

    mock_smtp.assert_not_called()


@pytest.mark.parametrize(
    "bad_message_id",
    [
        "",
        "   ",
        "no-brackets@example.com",
        "<missing-domain>",
        "<bad\r\nheader@example.com>",
        "<has spaces@example.com>",
        "<two@@example.com>",
        "<" + ("a" * 250) + "@example.com>",
        "<bad..domain@example..com>",
        123,
    ],
)
def test_send_automation_notification_email_rejects_invalid_message_id(
    smtp_config,
    monkeypatch,
    bad_message_id,
):
    mock_smtp = MagicMock(side_effect=AssertionError("SMTP must not be called"))
    monkeypatch.setattr(email_service.smtplib, "SMTP", mock_smtp)

    with pytest.raises(ValueError, match="Message-ID"):
        email_service.send_automation_notification_email(
            to_email="owner@example.com",
            subject="Subject",
            message="Body",
            organization_name="Test Retail",
            message_id=bad_message_id,
        )

    mock_smtp.assert_not_called()


@pytest.mark.parametrize(
    ("kwargs", "match"),
    [
        ({"subject": "Line1\r\nBcc: evil@example.com"}, "subject"),
        ({"subject": "Line1\nLine2"}, "subject"),
        ({"subject": "Bad\x00Subject"}, "subject"),
        ({"subject": "   "}, "subject"),
        ({"subject": "s" * 201}, "subject"),
        ({"message": "   "}, "message"),
        ({"message": "Bad\x00Message"}, "message"),
        ({"message": "m" * 5001}, "message"),
        ({"to_email": "owner\r\n@example.com"}, "recipient"),
        ({"to_email": "not-an-email"}, "recipient"),
        ({"organization_name": "Bad\r\nOrg"}, "organization name"),
        ({"organization_name": "   "}, "organization name"),
    ],
)
def test_send_automation_notification_email_rejects_unsafe_inputs(
    smtp_config,
    monkeypatch,
    kwargs,
    match,
):
    mock_smtp = MagicMock(side_effect=AssertionError("SMTP must not be called"))
    monkeypatch.setattr(email_service.smtplib, "SMTP", mock_smtp)

    payload = {
        "to_email": "owner@example.com",
        "subject": "Valid subject",
        "message": "Valid body",
        "organization_name": "Test Retail",
    }
    payload.update(kwargs)

    with pytest.raises(ValueError, match=match):
        email_service.send_automation_notification_email(**payload)

    mock_smtp.assert_not_called()
