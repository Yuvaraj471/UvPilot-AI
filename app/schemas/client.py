from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


class ClientCreate(BaseModel):
    """Validate data when creating a client."""

    name: str = Field(min_length=2, max_length=150)
    email: EmailStr | None = None
    phone: str | None = Field(default=None, max_length=20)
    company: str | None = Field(default=None, max_length=150)
    address: str | None = None
    notes: str | None = None
    assigned_to: UUID | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        value = value.strip()

        if len(value) < 2:
            raise ValueError("Client name must contain at least 2 characters.")

        return value

    @field_validator("phone", "company", "address", "notes")
    @classmethod
    def normalize_optional_strings(cls, value: str | None) -> str | None:
        if value is not None:
            value = value.strip()
            return value or None

        return value


class ClientUpdate(BaseModel):
    """Validate partial client updates."""

    name: str | None = Field(default=None, min_length=2, max_length=150)
    email: EmailStr | None = None
    phone: str | None = Field(default=None, max_length=20)
    company: str | None = Field(default=None, max_length=150)
    address: str | None = None
    notes: str | None = None
    assigned_to: UUID | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        if value is not None:
            value = value.strip()

            if len(value) < 2:
                raise ValueError("Client name must contain at least 2 characters.")

        return value

    @field_validator("phone", "company", "address", "notes")
    @classmethod
    def normalize_optional_strings(cls, value: str | None) -> str | None:
        if value is not None:
            value = value.strip()
            return value or None

        return value


class ClientResponse(BaseModel):
    """Represent a client returned by the API."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: UUID
    name: str
    email: EmailStr | None = None
    phone: str | None = None
    company: str | None = None
    address: str | None = None
    notes: str | None = None
    created_by: UUID
    assigned_to: UUID | None = None
    created_at: datetime
    updated_at: datetime


class ClientListResponse(BaseModel):
    """Represent a paginated client list."""

    items: list[ClientResponse]
    total: int = Field(ge=0)
    skip: int = Field(ge=0)
    limit: int = Field(gt=0)
