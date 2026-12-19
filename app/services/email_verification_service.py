import hashlib
import secrets
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.email_verification_token import EmailVerificationToken
from app.models.user import User

TOKEN_EXPIRY_MINUTES = 30


def generate_verification_token(db: Session, user: User) -> str:
    """Generate and store a hashed email verification token."""

    raw_token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()

    existing_token = db.scalar(
        select(EmailVerificationToken).where(EmailVerificationToken.user_id == user.id)
    )

    if existing_token:
        db.delete(existing_token)
        db.flush()

    verification_token = EmailVerificationToken(
        user_id=user.id,
        token_hash=token_hash,
        expires_at=datetime.now(UTC) + timedelta(minutes=TOKEN_EXPIRY_MINUTES),
    )

    db.add(verification_token)
    db.commit()

    return raw_token


def verify_email_token(db: Session, raw_token: str) -> User:
    """Verify an email token and mark the associated user as verified."""

    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()

    verification_token = db.scalar(
        select(EmailVerificationToken).where(EmailVerificationToken.token_hash == token_hash)
    )

    if not verification_token:
        raise ValueError("Invalid or expired verification token.")

    now = datetime.now(UTC)
    expires_at = verification_token.expires_at

    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=UTC)

    if verification_token.used_at is not None or expires_at <= now:
        raise ValueError("Invalid or expired verification token.")

    user = db.get(User, verification_token.user_id)

    if not user or not user.is_active:
        raise ValueError("Invalid or expired verification token.")

    user.is_email_verified = True
    verification_token.used_at = now

    db.commit()
    db.refresh(user)

    return user
