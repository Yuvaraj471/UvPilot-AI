from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

LeadStatus = Literal["new", "contacted", "qualified", "lost", "converted"]
LeadEditableStatus = Literal["new", "contacted", "qualified", "lost"]


class LeadCreate(BaseModel):
    """Validate data when creating a lead."""

    name: str = Field(min_length=2, max_length=150)
    email: EmailStr | None = None
    phone: str | None = Field(default=None, max_length=20)
    company: str | None = Field(default=None, max_length=150)
    source: str | None = Field(default=None, max_length=100)
    status: LeadEditableStatus = "new"
    notes: str | None = None
    assigned_to: UUID | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        value = value.strip()

        if len(value) < 2:
            raise ValueError("Lead name must contain at least 2 characters.")

        return value

    @field_validator("phone", "company", "source", "notes")
    @classmethod
    def normalize_optional_strings(cls, value: str | None) -> str | None:
        if value is not None:
            value = value.strip()
            return value or None

        return value


class LeadUpdate(BaseModel):
    """Validate partial lead updates."""

    name: str | None = Field(default=None, min_length=2, max_length=150)
    email: EmailStr | None = None
    phone: str | None = Field(default=None, max_length=20)
    company: str | None = Field(default=None, max_length=150)
    source: str | None = Field(default=None, max_length=100)
    status: LeadEditableStatus | None = None
    notes: str | None = None
    assigned_to: UUID | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        if value is not None:
            value = value.strip()

            if len(value) < 2:
                raise ValueError("Lead name must contain at least 2 characters.")

        return value

    @field_validator("phone", "company", "source", "notes")
    @classmethod
    def normalize_optional_strings(cls, value: str | None) -> str | None:
        if value is not None:
            value = value.strip()
            return value or None

        return value


class LeadResponse(BaseModel):
    """Represent a lead returned by the API."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: UUID
    name: str
    email: EmailStr | None = None
    phone: str | None = None
    company: str | None = None
    source: str | None = None
    status: LeadStatus
    notes: str | None = None
    created_by: UUID
    assigned_to: UUID | None = None
    converted_client_id: UUID | None = None
    created_at: datetime
    updated_at: datetime


class LeadListResponse(BaseModel):
    """Represent a paginated lead list."""

    items: list[LeadResponse]
    total: int = Field(ge=0)
    skip: int = Field(ge=0)
    limit: int = Field(gt=0)
