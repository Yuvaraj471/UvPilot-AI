from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


class UserRegister(BaseModel):
    """Validate email/password registration data."""

    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class UserLogin(BaseModel):
    """Validate email/password login data."""

    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class GoogleSignInRequest(BaseModel):
    """Validate a Google Sign-In ID token request."""

    id_token: str = Field(min_length=1)


class TokenResponse(BaseModel):
    """Represent an application authentication response."""

    access_token: str
    token_type: str = "bearer"


class UserResponse(BaseModel):
    """Represent safe user information returned by the API."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    email: EmailStr
    display_name: str | None = None
    is_email_verified: bool
    is_active: bool


class UserProfileUpdate(BaseModel):
    """Validate self-service user profile updates."""

    model_config = ConfigDict(extra="forbid")

    display_name: str | None = Field(default=None, max_length=120)

    @field_validator("display_name")
    @classmethod
    def validate_display_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        normalized = value.strip()
        if not normalized:
            return None
        if len(normalized) > 120:
            raise ValueError("Display name must be at most 120 characters.")
        return normalized


class ChangePasswordRequest(BaseModel):
    """Validate an authenticated password change submission."""

    model_config = ConfigDict(extra="forbid")

    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("New password cannot be blank.")
        return value


class RegistrationResponse(BaseModel):
    message: str
    email: EmailStr
    verification_required: bool = True


class EmailVerificationRequest(BaseModel):
    token: str = Field(min_length=1)


class ResendVerificationRequest(BaseModel):
    """Validate an email verification resend request."""

    email: EmailStr


class ForgotPasswordRequest(BaseModel):
    """Validate a forgot-password request."""

    email: EmailStr


class ResetPasswordRequest(BaseModel):
    """Validate a password reset submission."""

    token: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=8, max_length=128)

    @field_validator("token")
    @classmethod
    def validate_token(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Reset token is required.")
        return normalized

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Password cannot be blank.")
        return value
