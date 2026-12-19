import smtplib
import ssl
from email.message import EmailMessage
from html import escape
from urllib.parse import urlencode

from app.core.config import settings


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
        f"{settings.FRONTEND_URL.rstrip('/')}/accept-invitation?" f"{urlencode({'token': token})}"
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
