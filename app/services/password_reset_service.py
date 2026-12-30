import hashlib
import secrets
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.logging import get_logger
from app.core.security import hash_password
from app.models.password_reset_token import PasswordResetToken
from app.models.user import User

logger = get_logger(__name__)

PASSWORD_RESET_TOKEN_EXPIRY_MINUTES = 30
PASSWORD_RESET_COOLDOWN_SECONDS = 60

GENERIC_RESET_TOKEN_ERROR = "Invalid or expired password reset token."


def _is_postgresql(db: Session) -> bool:
    try:
        bind = db.get_bind()
    except Exception:
        return False
    return bind is not None and bind.dialect.name == "postgresql"


def _hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def create_password_reset_token(
    db: Session,
    email: str,
    *,
    now: datetime | None = None,
) -> tuple[User, str] | None:
    """Create and persist a hashed single-use password reset token if eligible.

    Returns ``None`` for non-existent, inactive, Google-only, or cooldown-throttled
    accounts without disclosing account state.
    """

    current = (now or datetime.now(UTC)).astimezone(UTC)
    normalized_email = email.strip().lower()

    user = db.scalar(select(User).where(User.email == normalized_email))
    if user is None or not user.is_active or user.password_hash is None:
        return None

    existing_token = db.scalar(
        select(PasswordResetToken).where(PasswordResetToken.user_id == user.id)
    )
    if existing_token is not None:
        created_at = existing_token.created_at
        if created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=UTC)
        cooldown_end = created_at + timedelta(seconds=PASSWORD_RESET_COOLDOWN_SECONDS)
        if existing_token.used_at is None and current < cooldown_end:
            return None
        db.delete(existing_token)
        db.flush()

    raw_token = secrets.token_urlsafe(32)
    reset_token = PasswordResetToken(
        user_id=user.id,
        token_hash=_hash_token(raw_token),
        expires_at=current + timedelta(minutes=PASSWORD_RESET_TOKEN_EXPIRY_MINUTES),
        created_at=current,
    )

    try:
        db.add(reset_token)
        db.commit()
    except Exception:
        db.rollback()
        raise

    return user, raw_token


def reset_password_with_token(
    db: Session,
    raw_token: str,
    new_password: str,
    *,
    now: datetime | None = None,
) -> User:
    """Atomically consume a reset token, update password hash, and revoke existing JWTs."""

    if not raw_token or not raw_token.strip():
        raise ValueError(GENERIC_RESET_TOKEN_ERROR)
    if not new_password or not new_password.strip() or not (8 <= len(new_password) <= 128):
        raise ValueError("Password must be between 8 and 128 characters.")

    current = (now or datetime.now(UTC)).astimezone(UTC)
    token_hash = _hash_token(raw_token.strip())
    is_pg = _is_postgresql(db)

    try:
        token_stmt = select(PasswordResetToken).where(PasswordResetToken.token_hash == token_hash)
        if is_pg:
            token_stmt = token_stmt.with_for_update()

        reset_token = db.scalar(token_stmt)
        if reset_token is None:
            db.rollback()
            raise ValueError(GENERIC_RESET_TOKEN_ERROR)

        expires_at = reset_token.expires_at
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=UTC)

        if reset_token.used_at is not None or expires_at <= current:
            db.rollback()
            raise ValueError(GENERIC_RESET_TOKEN_ERROR)

        user_stmt = select(User).where(User.id == reset_token.user_id)
        if is_pg:
            user_stmt = user_stmt.with_for_update()

        user = db.scalar(user_stmt)
        if user is None or not user.is_active or user.password_hash is None:
            db.rollback()
            raise ValueError(GENERIC_RESET_TOKEN_ERROR)

        user.password_hash = hash_password(new_password)
        user.token_version = user.token_version + 1
        reset_token.used_at = current

        db.commit()
        db.refresh(user)
    except ValueError:
        raise
    except Exception:
        db.rollback()
        raise

    logger.info("Password reset completed.")
    return user
