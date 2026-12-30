import re
import smtplib
import ssl
from email.message import EmailMessage
from html import escape
from urllib.parse import urlencode
from uuid import uuid4

from app.core.config import settings

MAX_NOTIFICATION_SUBJECT_LENGTH = 200
MAX_NOTIFICATION_MESSAGE_LENGTH = 5000
MAX_MESSAGE_ID_LENGTH = 254
_MESSAGE_ID_PATTERN = re.compile(r"^<[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*>$")


def send_verification_email(to_email: str, token: str) -> None:
    """Send an email verification link using the configured SMTP server."""

    if not all(
        [
            settings.SMTP_USERNAME,
            settings.SMTP_PASSWORD,
            settings.SMTP_FROM_EMAIL,
        ]
    ):
        raise RuntimeError("Email SMTP configuration is incomplete.")

    verification_url = (
        f"{settings.FRONTEND_URL.rstrip('/')}/verify-email?" f"{urlencode({'token': token})}"
    )

    message = EmailMessage()
    message["Subject"] = "Verify your UvPilot-AI account"
    message["From"] = f"{settings.SMTP_FROM_NAME} <{settings.SMTP_FROM_EMAIL}>"
    message["To"] = to_email

    message.set_content(
        "Welcome to UvPilot-AI!\n\n"
        "Please verify your email address using the link below:\n\n"
        f"{verification_url}\n\n"
        "This link expires in 30 minutes.\n"
        "If you did not create this account, please ignore this email."
    )

    message.add_alternative(
        f"""
        <html>
            <body>
                <h2>Welcome to UvPilot-AI!</h2>
                <p>Please verify your email address.</p>
                <p>
                    <a href="{verification_url}">
                        Verify Email Address
                    </a>
                </p>
                <p>This link expires in 30 minutes.</p>
                <p>If you did not create this account, ignore this email.</p>
            </body>
        </html>
        """,
        subtype="html",
    )

    _send_email(message)


def send_organization_invitation_email(
    to_email: str,
    token: str,
    organization_name: str,
    role: str,
) -> None:
    """Send an organization invitation email."""

    if not all(
        [
            settings.SMTP_USERNAME,
            settings.SMTP_PASSWORD,
            settings.SMTP_FROM_EMAIL,
        ]
    ):
        raise RuntimeError("Email SMTP configuration is incomplete.")

    invitation_url = (
        f"{settings.FRONTEND_URL.rstrip('/')}/accept-invite?" f"{urlencode({'token': token})}"
    )

    safe_organization_name = escape(organization_name)
    safe_role = escape(role)

    message = EmailMessage()
    message["Subject"] = f"Invitation to join {organization_name} on UvPilot-AI"
    message["From"] = f"{settings.SMTP_FROM_NAME} <{settings.SMTP_FROM_EMAIL}>"
    message["To"] = to_email

    message.set_content(
        f"You have been invited to join {organization_name} on UvPilot-AI.\n\n"
        f"Your assigned role is: {role}.\n\n"
        "Accept your invitation using the link below:\n\n"
        f"{invitation_url}\n\n"
        f"This invitation expires in {settings.INVITATION_EXPIRE_HOURS} hours.\n"
        "If you were not expecting this invitation, you can ignore this email."
    )

    message.add_alternative(
        f"""
        <html>
            <body>
                <h2>You're invited to UvPilot-AI!</h2>
                <p>
                    You have been invited to join
                    <strong>{safe_organization_name}</strong>.
                </p>
                <p>Your assigned role is: <strong>{safe_role}</strong>.</p>
                <p>
                    <a href="{invitation_url}">
                        Accept Invitation
                    </a>
                </p>
                <p>
                    This invitation expires in
                    {settings.INVITATION_EXPIRE_HOURS} hours.
                </p>
                <p>
                    If you were not expecting this invitation,
                    you can ignore this email.
                </p>
            </body>
        </html>
        """,
        subtype="html",
    )

    _send_email(message)


def _validate_message_id(message_id: str | None, fallback_sender: str) -> str:
    """Validate a caller-supplied RFC 5322 Message-ID or generate a safe default."""

    if message_id is None:
        domain = fallback_sender.rsplit("@", 1)[-1].strip().lower()
        if not domain or not re.fullmatch(r"[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*", domain):
            domain = "uvpilot.local"
        return f"<uvpilot-{uuid4().hex}@{domain}>"

    if not isinstance(message_id, str):
        raise ValueError("Message-ID must be a string.")

    if any(ch in message_id for ch in ("\r", "\n", "\x00")):
        raise ValueError("Message-ID contains invalid control characters.")

    normalized = message_id.strip()
    if not normalized or len(normalized) > MAX_MESSAGE_ID_LENGTH:
        raise ValueError(f"Message-ID must be between 1 and {MAX_MESSAGE_ID_LENGTH} characters.")

    if not _MESSAGE_ID_PATTERN.fullmatch(normalized):
        raise ValueError("Message-ID must use a valid <local@domain> format.")

    return normalized


def send_automation_notification_email(
    to_email: str,
    subject: str,
    message: str,
    organization_name: str,
    *,
    message_id: str | None = None,
) -> str:
    """Send a plain-text and HTML-escaped automation notification email.

    Returns the RFC 5322 Message-ID header value used for the message.
    Note: setting a deterministic Message-ID aids correlation and client
    deduplication, but SMTP itself does not guarantee exactly-once delivery.
    """

    if not all(
        [
            settings.SMTP_USERNAME,
            settings.SMTP_PASSWORD,
            settings.SMTP_FROM_EMAIL,
        ]
    ):
        raise RuntimeError("Email SMTP configuration is incomplete.")

    if not isinstance(to_email, str) or any(ch in to_email for ch in ("\r", "\n", "\x00")):
        raise ValueError("A valid recipient email address is required.")
    normalized_to = to_email.strip()
    if not normalized_to or "@" not in normalized_to:
        raise ValueError("A valid recipient email address is required.")

    if not isinstance(subject, str) or any(ch in subject for ch in ("\r", "\n", "\x00")):
        raise ValueError("A valid notification subject is required.")
    normalized_subject = subject.strip()
    if not normalized_subject or len(normalized_subject) > MAX_NOTIFICATION_SUBJECT_LENGTH:
        raise ValueError(
            f"Notification subject must be between 1 and {MAX_NOTIFICATION_SUBJECT_LENGTH} "
            "characters."
        )

    if not isinstance(message, str) or "\x00" in message:
        raise ValueError("A valid notification message is required.")
    normalized_message = message.strip()
    if not normalized_message or len(normalized_message) > MAX_NOTIFICATION_MESSAGE_LENGTH:
        raise ValueError(
            f"Notification message must be between 1 and {MAX_NOTIFICATION_MESSAGE_LENGTH} "
            "characters."
        )

    if not isinstance(organization_name, str) or any(
        ch in organization_name for ch in ("\r", "\n", "\x00")
    ):
        raise ValueError("A valid organization name is required.")
    normalized_org_name = organization_name.strip()
    if not normalized_org_name:
        raise ValueError("A valid organization name is required.")

    resolved_message_id = _validate_message_id(
        message_id,
        fallback_sender=settings.SMTP_FROM_EMAIL,
    )

    safe_org_name = escape(normalized_org_name, quote=True)
    safe_subject = escape(normalized_subject, quote=True)
    safe_message_html = (
        escape(normalized_message, quote=True)
        .replace("\r\n", "\n")
        .replace("\r", "\n")
        .replace("\n", "<br>\n")
    )

    email_message = EmailMessage()
    email_message["Subject"] = normalized_subject
    email_message["From"] = f"{settings.SMTP_FROM_NAME} <{settings.SMTP_FROM_EMAIL}>"
    email_message["To"] = normalized_to
    email_message["Message-ID"] = resolved_message_id

    email_message.set_content(
        f"{normalized_message}\n\n"
        "---\n"
        f"Sent via UvPilot-AI on behalf of {normalized_org_name}"
    )

    email_message.add_alternative(
        f"""
        <html>
            <body>
                <h2>{safe_subject}</h2>
                <p>{safe_message_html}</p>
                <hr>
                <p>Sent via UvPilot-AI on behalf of <strong>{safe_org_name}</strong>.</p>
            </body>
        </html>
        """,
        subtype="html",
    )

    _send_email(email_message)
    return resolved_message_id


def send_password_reset_email(to_email: str, token: str) -> None:
    """Send a password reset link using the configured SMTP server."""

    if not all(
        [
            settings.SMTP_USERNAME,
            settings.SMTP_PASSWORD,
            settings.SMTP_FROM_EMAIL,
        ]
    ):
        raise RuntimeError("Email SMTP configuration is incomplete.")

    reset_url = f"{settings.FRONTEND_URL.rstrip('/')}/reset-password?{urlencode({'token': token})}"

    message = EmailMessage()
    message["Subject"] = "Reset your UvPilot-AI password"
    message["From"] = f"{settings.SMTP_FROM_NAME} <{settings.SMTP_FROM_EMAIL}>"
    message["To"] = to_email

    message.set_content(
        "We received a request to reset your UvPilot-AI password.\n\n"
        "Use the link below to choose a new password:\n\n"
        f"{reset_url}\n\n"
        "This link expires in 30 minutes and can only be used once.\n"
        "If you did not request a password reset, you can safely ignore this email."
    )

    message.add_alternative(
        f"""
        <html>
            <body>
                <h2>Reset your UvPilot-AI password</h2>
                <p>We received a request to reset your password.</p>
                <p>
                    <a href="{reset_url}">
                        Reset Password
                    </a>
                </p>
                <p>This link expires in 30 minutes and can only be used once.</p>
                <p>If you did not request a password reset, you can safely ignore this email.</p>
            </body>
        </html>
        """,
        subtype="html",
    )

    _send_email(message)


def _send_email(message: EmailMessage) -> None:
    """Send an email through the configured SMTP server."""

    context = ssl.create_default_context()

    with smtplib.SMTP(
        settings.SMTP_HOST,
        settings.SMTP_PORT,
        timeout=15,
    ) as server:
        server.ehlo()

        if settings.SMTP_USE_TLS:
            server.starttls(context=context)
            server.ehlo()

        server.login(
            settings.SMTP_USERNAME,
            settings.SMTP_PASSWORD.get_secret_value(),
        )

        server.send_message(message)
