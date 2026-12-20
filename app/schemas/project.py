from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

ProjectStatus = Literal[
    "planning",
    "active",
    "on_hold",
    "completed",
    "cancelled",
]

ProjectEditableStatus = Literal[
    "planning",
    "active",
    "on_hold",
    "completed",
    "cancelled",
]

ProjectPriority = Literal["low", "medium", "high", "urgent"]


class ProjectCreate(BaseModel):
    """Validate data when creating a project."""

    client_id: UUID | None = None
    name: str = Field(min_length=2, max_length=150)
    description: str | None = None
    status: ProjectEditableStatus = "planning"
    priority: ProjectPriority = "medium"
    start_date: date | None = None
    due_date: date | None = None
    assigned_to: UUID | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        value = value.strip()

        if len(value) < 2:
            raise ValueError("Project name must contain at least 2 characters.")

        return value

    @field_validator("description")
    @classmethod
    def normalize_description(cls, value: str | None) -> str | None:
        if value is not None:
            value = value.strip()
            return value or None

        return value

    @model_validator(mode="after")
    def validate_dates(self):
        if (
            self.start_date is not None
            and self.due_date is not None
            and self.due_date < self.start_date
        ):
            raise ValueError("Project due date cannot be before its start date.")

        return self


class ProjectUpdate(BaseModel):
    """Validate partial project updates."""

    client_id: UUID | None = None
    name: str | None = Field(default=None, min_length=2, max_length=150)
    description: str | None = None
    status: ProjectEditableStatus | None = None
    priority: ProjectPriority | None = None
    start_date: date | None = None
    due_date: date | None = None
    assigned_to: UUID | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        if value is not None:
            value = value.strip()

            if len(value) < 2:
                raise ValueError("Project name must contain at least 2 characters.")

        return value

    @field_validator("description")
    @classmethod
    def normalize_description(cls, value: str | None) -> str | None:
        if value is not None:
            value = value.strip()
            return value or None

        return value

    @model_validator(mode="after")
    def validate_dates(self):
        if (
            self.start_date is not None
            and self.due_date is not None
            and self.due_date < self.start_date
        ):
            raise ValueError("Project due date cannot be before its start date.")

        return self


class ProjectResponse(BaseModel):
    """Represent a project returned by the API."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: UUID
    client_id: UUID | None = None
    name: str
    description: str | None = None
    status: ProjectStatus
    priority: ProjectPriority
    start_date: date | None = None
    due_date: date | None = None
    created_by: UUID
    assigned_to: UUID | None = None
    created_at: datetime
    updated_at: datetime


class ProjectListResponse(BaseModel):
    """Represent a paginated project list."""

    items: list[ProjectResponse]
    total: int = Field(ge=0)
    skip: int = Field(ge=0)
    limit: int = Field(gt=0)
