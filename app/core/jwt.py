from datetime import UTC, datetime, timedelta
from uuid import UUID

import jwt

from app.core.config import settings


def create_access_token(user_id: UUID, token_version: int = 0) -> str:
    """Create a signed JWT access token bound to the user's current token_version."""

    if isinstance(token_version, bool) or not isinstance(token_version, int) or token_version < 0:
        raise ValueError("token_version must be a non-negative integer.")

    now = datetime.now(UTC)
    expires_at = now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)

    payload = {
        "sub": str(user_id),
        "iat": now,
        "exp": expires_at,
        "type": "access",
        "tv": token_version,
    }

    return jwt.encode(
        payload,
        settings.SECRET_KEY.get_secret_value(),
        algorithm=settings.ALGORITHM,
    )


def decode_access_token(token: str) -> dict:
    """Decode and validate a JWT access token including required token_version (tv)."""

    payload = jwt.decode(
        token,
        settings.SECRET_KEY.get_secret_value(),
        algorithms=[settings.ALGORITHM],
        options={"require": ["sub", "iat", "exp", "type", "tv"]},
    )

    if payload.get("type") != "access":
        raise jwt.InvalidTokenError("Invalid token type.")

    token_version = payload.get("tv")
    if isinstance(token_version, bool) or not isinstance(token_version, int) or token_version < 0:
        raise jwt.InvalidTokenError("Invalid token version.")

    return payload
