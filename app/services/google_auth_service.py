from google.auth.exceptions import GoogleAuthError
from google.auth.transport import requests
from google.oauth2 import id_token

from app.core.config import settings


def verify_google_id_token(token: str) -> dict:
    """Verify a Google ID token and return its trusted identity claims."""

    client_id = settings.GOOGLE_CLIENT_ID

    if not client_id:
        raise ValueError("Google Sign-In is not configured.")

    try:
        claims = id_token.verify_oauth2_token(
            token,
            requests.Request(),
            audience=client_id,
        )
    except (ValueError, GoogleAuthError) as exc:
        raise ValueError("Invalid Google ID token.") from exc

    if claims.get("iss") not in {
        "accounts.google.com",
        "https://accounts.google.com",
    }:
        raise ValueError("Invalid Google token issuer.")

    if not claims.get("email_verified", False):
        raise ValueError("Google email address is not verified.")

    google_sub = claims.get("sub")
    email = claims.get("email")

    if not google_sub or not email:
        raise ValueError("Google token is missing required identity claims.")

    return {
        "google_sub": google_sub,
        "email": email.lower(),
        "is_email_verified": True,
    }
