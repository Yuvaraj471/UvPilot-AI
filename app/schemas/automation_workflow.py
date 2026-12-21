from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

AutomationTriggerType = Literal["event", "scheduled", "manual"]


class AutomationWorkflowCreate(BaseModel):
    """Validate data when creating an automation workflow."""

    name: str = Field(min_length=2, max_length=150)
    description: str | None = None
    trigger_type: AutomationTriggerType = "manual"
    trigger_config: dict = Field(default_factory=dict)
    workflow_config: dict = Field(default_factory=dict)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        value = value.strip()

        if len(value) < 2:
            raise ValueError("Workflow name must contain at least 2 characters.")

        return value

    @field_validator("description")
    @classmethod
    def normalize_description(cls, value: str | None) -> str | None:
        if value is not None:
            value = value.strip()
            return value or None

        return value


class AutomationWorkflowUpdate(BaseModel):
    """Validate partial automation workflow updates."""

    name: str | None = Field(default=None, min_length=2, max_length=150)
    description: str | None = None
    trigger_type: AutomationTriggerType | None = None
    trigger_config: dict | None = None
    workflow_config: dict | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        if value is not None:
            value = value.strip()

            if len(value) < 2:
                raise ValueError("Workflow name must contain at least 2 characters.")

        return value

    @field_validator("description")
    @classmethod
    def normalize_description(cls, value: str | None) -> str | None:
        if value is not None:
            value = value.strip()
            return value or None

        return value


class AutomationWorkflowResponse(BaseModel):
    """Represent an automation workflow returned by the API."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: UUID
    name: str
    description: str | None = None
    trigger_type: AutomationTriggerType
    trigger_config: dict
    workflow_config: dict
    is_active: bool
    created_by: UUID
    created_at: datetime
    updated_at: datetime


class AutomationWorkflowListResponse(BaseModel):
    """Represent a paginated automation workflow list."""

    items: list[AutomationWorkflowResponse]
    total: int = Field(ge=0)
    skip: int = Field(ge=0)
    limit: int = Field(gt=0)
