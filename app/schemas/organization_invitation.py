from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    field_validator,
)

MemberRole = Literal["owner", "admin", "manager", "staff"]
InvitationRole = Literal["admin", "manager", "staff"]


class OrganizationInvitationCreate(BaseModel):
    """Validate a new organization invitation."""

    email: EmailStr
    role: InvitationRole = "staff"

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> EmailStr:
        return str(value).strip().lower()


class OrganizationInvitationAcceptRequest(BaseModel):
    """Validate an organization invitation acceptance request."""

    token: str = Field(min_length=1, max_length=512)


class OrganizationInvitationResponse(BaseModel):
    """Represent an organization invitation."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: UUID
    email: EmailStr
    role: InvitationRole
    expires_at: datetime
    accepted_at: datetime | None = None
    revoked_at: datetime | None = None
    created_at: datetime


class OrganizationInvitationListResponse(BaseModel):
    """Represent a list of pending organization invitations."""

    items: list[OrganizationInvitationResponse]
    total: int = Field(ge=0)


class OrganizationMemberResponse(BaseModel):
    """Represent an organization member."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    organization_id: UUID
    role: MemberRole
    is_active: bool
    created_at: datetime


class OrganizationMemberListResponse(BaseModel):
    """Represent a paginated organization member list."""

    items: list[OrganizationMemberResponse]
    total: int = Field(ge=0)
    skip: int = Field(ge=0)
    limit: int = Field(gt=0)


class OrganizationMemberRoleUpdate(BaseModel):
    """Validate an organization member role update."""

    role: Literal["admin", "manager", "staff"]
