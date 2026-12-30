from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.jwt import create_access_token
from app.core.security import hash_password, verify_password
from app.models.user import User
from app.services.email_verification_service import generate_verification_token
from app.services.google_auth_service import verify_google_id_token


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
