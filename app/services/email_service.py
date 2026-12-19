import smtplib
import ssl
from email.message import EmailMessage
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
