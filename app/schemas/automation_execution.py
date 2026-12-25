from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

AutomationExecutionStatus = Literal[
    "pending",
    "running",
    "completed",
    "failed",
    "cancelled",
    "awaiting_approval",
]

AutomationExecutionLogLevel = Literal[
    "debug",
    "info",
    "warning",
    "error",
    "critical",
]


class AutomationExecutionCreate(BaseModel):
    """Validate data when requesting an automation execution."""

    workflow_id: UUID
    trigger_event_id: str | None = Field(default=None, max_length=255)
    input_data: dict = Field(default_factory=dict)

    @field_validator("trigger_event_id")
    @classmethod
    def normalize_trigger_event_id(cls, value: str | None) -> str | None:
        if value is None:
            return None

        value = value.strip()
        return value or None


class AutomationExecutionResponse(BaseModel):
    """Represent an automation execution."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: UUID
    workflow_id: UUID
    requested_by: UUID | None
    status: AutomationExecutionStatus
    risk_level: Literal["low", "medium", "high", "critical"]
    trigger_event_id: str | None
    input_data: dict
    output_data: dict | None
    error_message: str | None
    requires_approval: bool
    approved_by: UUID | None
    approved_at: datetime | None
    started_at: datetime | None
    completed_at: datetime | None
    created_at: datetime


class AutomationExecutionLogResponse(BaseModel):
    """Represent an automation execution log."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: UUID
    execution_id: UUID
    step_name: str
    log_level: AutomationExecutionLogLevel
    message: str
    details: dict
    created_at: datetime


class AutomationExecutionLogListResponse(BaseModel):
    """Represent a paginated list of execution logs."""

    items: list[AutomationExecutionLogResponse]
    total: int
    skip: int
    limit: int


class AutomationExecutionListResponse(BaseModel):
    """Represent a paginated list of automation executions."""

    items: list[AutomationExecutionResponse]
    total: int
    skip: int
    limit: int


class AutomationExecutionReject(BaseModel):
    """Validate the reason for rejecting an automation execution."""

    reason: str = Field(min_length=10, max_length=1000)

    @field_validator("reason")
    @classmethod
    def normalize_reason(cls, value: str) -> str:
        value = value.strip()

        if len(value) < 10:
            raise ValueError("Rejection reason must contain at least 10 characters.")

        return value
