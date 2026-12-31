from uuid import UUID

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.jwt import create_access_token
from app.core.logging import get_logger
from app.core.security import hash_password, verify_password
from app.models.user import User
from app.services.email_verification_service import generate_verification_token
from app.services.google_auth_service import verify_google_id_token

logger = get_logger(__name__)


def _is_postgresql(db: Session) -> bool:
    try:
        bind = db.get_bind()
    except Exception:
        return False
    return bind is not None and bind.dialect.name == "postgresql"


def register_user(
    db: Session,
    email: str,
    password: str,
) -> tuple[User, str]:
    """Register a new user with email and password."""

    normalized_email = email.strip().lower()

    existing_user = db.scalar(select(User).where(User.email == normalized_email))

    if existing_user:
        raise ValueError("An account with this email already exists.")

    user = User(
        email=normalized_email,
        password_hash=hash_password(password),
        is_email_verified=False,
    )

    try:
        db.add(user)
        db.commit()
        db.refresh(user)
    except IntegrityError as exc:
        db.rollback()
        raise ValueError("An account with this email already exists.") from exc

    verification_token = generate_verification_token(db, user)

    return user, verification_token


def authenticate_user(
    db: Session,
    email: str,
    password: str,
) -> tuple[User, str]:
    """Authenticate a user with email and password."""

    normalized_email = email.strip().lower()

    user = db.scalar(select(User).where(User.email == normalized_email))

    if not user or not user.password_hash:
        raise ValueError("Invalid email or password.")

    if not verify_password(password, user.password_hash):
        raise ValueError("Invalid email or password.")

    if not user.is_active:
        raise ValueError("This account is inactive.")

    if not user.is_email_verified:
        raise ValueError("Please verify your email before signing in.")

    return user, create_access_token(user.id, user.token_version)


def authenticate_google_user(
    db: Session,
    google_token: str,
) -> tuple[User, str]:
    """Authenticate or register a user through Google Sign-In."""

    identity = verify_google_id_token(google_token)

    google_sub = identity["google_sub"]
    email = identity["email"]

    user = db.scalar(select(User).where(User.google_sub == google_sub))

    if user:
        if not user.is_active:
            raise ValueError("This account is inactive.")

        return user, create_access_token(user.id, user.token_version)

    existing_user = db.scalar(select(User).where(User.email == email))

    if existing_user:
        raise ValueError(
            "An account with this email already exists. "
            "Sign in using your existing method before linking Google."
        )

    user = User(
        email=email,
        google_sub=google_sub,
        password_hash=None,
        is_email_verified=True,
    )

    try:
        db.add(user)
        db.commit()
        db.refresh(user)
    except IntegrityError as exc:
        db.rollback()
        raise ValueError("Unable to create the Google account. Please try again.") from exc

    return user, create_access_token(user.id, user.token_version)


def update_user_profile(
    db: Session,
    user: User,
    *,
    display_name: str | None,
) -> User:
    """Update the authenticated user's personal display name."""

    user.display_name = display_name
    try:
        db.commit()
        db.refresh(user)
    except Exception:
        db.rollback()
        raise
    return user


def change_user_password(
    db: Session,
    user_id: UUID,
    current_password: str,
    new_password: str,
) -> User:
    """Verify current password, update hash, and revoke existing JWTs via token_version."""

    if not new_password or not new_password.strip() or not (8 <= len(new_password) <= 128):
        raise ValueError("New password must be between 8 and 128 characters.")

    stmt = select(User).where(User.id == user_id)
    if _is_postgresql(db):
        stmt = stmt.with_for_update()

    user = db.scalar(stmt)
    if user is None or not user.is_active:
        raise ValueError("User account is unavailable.")

    if user.password_hash is None:
        raise ValueError("Password change is unavailable for accounts signed in only with Google.")

    if not verify_password(current_password, user.password_hash):
        raise ValueError("Current password is incorrect.")

    if current_password == new_password or verify_password(new_password, user.password_hash):
        raise ValueError("New password must be different from your current password.")

    user.password_hash = hash_password(new_password)
    user.token_version = user.token_version + 1

    try:
        db.commit()
        db.refresh(user)
    except Exception:
        db.rollback()
        raise

    logger.info("Authenticated password change completed.")
    return user
