import smtplib
from datetime import UTC, datetime, timedelta
from uuid import UUID

import jwt
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.jwt import decode_access_token
from app.core.logging import get_logger
from app.core.rate_limit import rate_limit_auth, rate_limit_user
from app.models.email_verification_token import EmailVerificationToken
from app.models.user import User
from app.schemas.auth import (
    ChangePasswordRequest,
    EmailVerificationRequest,
    ForgotPasswordRequest,
    GoogleSignInRequest,
    RegistrationResponse,
    ResendVerificationRequest,
    ResetPasswordRequest,
    TokenResponse,
    UserLogin,
    UserProfileUpdate,
    UserRegister,
    UserResponse,
)
from app.services.auth_service import (
    authenticate_google_user,
    authenticate_user,
    change_user_password,
    register_user,
    update_user_profile,
)
from app.services.email_service import send_password_reset_email, send_verification_email
from app.services.email_verification_service import (
    generate_verification_token,
    verify_email_token,
)
from app.services.password_reset_service import (
    create_password_reset_token,
    reset_password_with_token,
)

logger = get_logger(__name__)

router = APIRouter(prefix="/auth", tags=["Authentication"])

bearer_scheme = HTTPBearer()

RESEND_VERIFICATION_COOLDOWN_SECONDS = 60


@router.post(
    "/register",
    response_model=RegistrationResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit_auth("register"))],
)
def register(
    user_data: UserRegister,
    db: Session = Depends(get_db),
):
    """Register a new user and send an email verification link."""

    try:
        user, verification_token = register_user(
            db,
            user_data.email,
            user_data.password,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc

    try:
        send_verification_email(user.email, verification_token)
    except (smtplib.SMTPException, OSError, RuntimeError) as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Your account was created, but the verification email "
                "could not be sent. Please try again later."
            ),
        ) from exc

    return RegistrationResponse(
        message="Registration successful. Please verify your email.",
        email=user.email,
        verification_required=True,
    )


@router.post(
    "/resend-verification",
    dependencies=[Depends(rate_limit_auth("resend_verification"))],
)
def resend_verification_email(
    request: ResendVerificationRequest,
    db: Session = Depends(get_db),
):
    """Resend an email verification link without revealing account existence."""

    generic_response = {
        "message": ("If an eligible account exists, a verification email " "will be sent shortly.")
    }

    normalized_email = str(request.email).strip().lower()

    user = db.scalar(select(User).where(User.email == normalized_email))

    if not user or not user.is_active or user.is_email_verified:
        return generic_response

    existing_token = db.scalar(
        select(EmailVerificationToken).where(EmailVerificationToken.user_id == user.id)
    )

    if existing_token:
        created_at = existing_token.created_at

        if created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=UTC)

        cooldown_end = created_at + timedelta(seconds=RESEND_VERIFICATION_COOLDOWN_SECONDS)

        if datetime.now(UTC) < cooldown_end:
            return generic_response

    try:
        verification_token = generate_verification_token(db, user)
        send_verification_email(user.email, verification_token)
    except (smtplib.SMTPException, OSError, RuntimeError):
        return generic_response

    return generic_response


@router.post(
    "/verify-email",
    dependencies=[Depends(rate_limit_auth("verify_email"))],
)
def verify_email(
    request: EmailVerificationRequest,
    db: Session = Depends(get_db),
):
    """Verify a user's email address."""

    try:
        user = verify_email_token(db, request.token)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    return {
        "message": "Email verified successfully. You can now sign in.",
        "email": user.email,
    }


@router.post(
    "/login",
    response_model=TokenResponse,
    dependencies=[Depends(rate_limit_auth("login"))],
)
def login(
    user_data: UserLogin,
    db: Session = Depends(get_db),
):
    """Authenticate a user using email and password."""

    try:
        _, token = authenticate_user(
            db,
            user_data.email,
            user_data.password,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    return TokenResponse(access_token=token)


@router.post(
    "/google",
    response_model=TokenResponse,
    dependencies=[Depends(rate_limit_auth("google"))],
)
def google_sign_in(
    request: GoogleSignInRequest,
    db: Session = Depends(get_db),
):
    """Authenticate or register a user using Google Sign-In."""

    if not settings.GOOGLE_CLIENT_ID:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google Sign-In is not configured.",
        )

    try:
        _, token = authenticate_google_user(
            db,
            request.id_token,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    return TokenResponse(access_token=token)


@router.post(
    "/forgot-password",
    dependencies=[Depends(rate_limit_auth("forgot_password"))],
)
def forgot_password(
    request: ForgotPasswordRequest,
    db: Session = Depends(get_db),
):
    """Send a password reset email without revealing account existence or auth method."""

    generic_response = {
        "message": "If an eligible account exists, a password reset email will be sent shortly."
    }

    issued = create_password_reset_token(db, str(request.email))
    if issued is None:
        return generic_response

    user, raw_token = issued
    try:
        send_password_reset_email(user.email, raw_token)
    except (smtplib.SMTPException, OSError, RuntimeError) as exc:
        logger.error(
            "Password reset email delivery failed (error_type=%s).",
            type(exc).__name__,
            extra={"error_type": type(exc).__name__},
        )
        return generic_response

    logger.info("Password reset requested.")
    return generic_response


@router.post(
    "/reset-password",
    dependencies=[Depends(rate_limit_auth("reset_password"))],
)
def reset_password(
    request: ResetPasswordRequest,
    db: Session = Depends(get_db),
):
    """Reset a user's password with a valid single-use token and revoke existing JWTs."""

    try:
        reset_password_with_token(db, request.token, request.new_password)
    except ValueError as exc:
        logger.warning(
            "Password reset rejected (error_type=%s).",
            type(exc).__name__,
            extra={"error_type": type(exc).__name__},
        )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    return {"message": "Password reset successfully. Please sign in with your new password."}


def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    """Validate the access token, active status, and token_version revocation claim."""

    try:
        payload = decode_access_token(credentials.credentials)
        user_id = UUID(payload["sub"])
        token_version = payload["tv"]
    except (jwt.PyJWTError, ValueError, KeyError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    user = db.scalar(select(User).where(User.id == user_id))

    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account is unavailable.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if token_version != user.token_version:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return user


@router.get(
    "/me",
    response_model=UserResponse,
)
def get_me(
    current_user: User = Depends(get_current_user),
):
    """Return the currently authenticated user's profile."""

    return current_user


@router.patch(
    "/me",
    response_model=UserResponse,
)
def update_me(
    profile_data: UserProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Update the currently authenticated user's display name."""

    return update_user_profile(
        db,
        current_user,
        display_name=profile_data.display_name,
    )


@router.post(
    "/change-password",
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(rate_limit_user("change_password"))],
)
def change_password(
    request: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Change the authenticated user's password and revoke all existing JWTs."""

    try:
        change_user_password(
            db,
            current_user.id,
            request.current_password,
            request.new_password,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    return {"message": "Password changed successfully. Please sign in again."}
