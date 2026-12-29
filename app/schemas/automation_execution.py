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
    attempt_count: int
    max_attempts: int
    next_retry_at: datetime | None
    started_at: datetime | None
    completed_at: datetime | None
    created_at: datetime
    updated_at: datetime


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


class AutomationExecutionCancel(BaseModel):
    """Validate optional reason for cancelling an eligible execution."""

    reason: str | None = Field(default=None, max_length=1000)

    @field_validator("reason")
    @classmethod
    def normalize_reason(cls, value: str | None) -> str | None:
        if value is None:
            return None

        normalized = value.strip()
        return normalized or None


class AutomationExecutionRetry(BaseModel):
    """Validate optional reason for manually retrying a failed execution."""

    reason: str | None = Field(default=None, max_length=1000)

    @field_validator("reason")
    @classmethod
    def normalize_reason(cls, value: str | None) -> str | None:
        if value is None:
            return None

        normalized = value.strip()
        return normalized or None


class AutomationExecutionSummaryResponse(BaseModel):
    """Aggregate execution counts and operational indicators for one organization."""

    total: int
    pending: int
    running: int
    awaiting_approval: int
    completed: int
    failed: int
    cancelled: int
    scheduled_retries: int
    retry_due: int
    failed_retry_eligible: int
    exhausted_attempts: int
    stale_running: int
    oldest_pending_at: datetime | None
    oldest_running_at: datetime | None
    lease_timeout_seconds: int
    generated_at: datetime
