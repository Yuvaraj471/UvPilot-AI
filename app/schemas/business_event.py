from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

BusinessEventType = Literal[
    "lead.created",
    "client.created",
    "project.created",
    "task.completed",
    "invoice.created",
    "payment.received",
]


class BusinessEvent(BaseModel):
    """Represent a business event that can trigger automation workflows."""

    model_config = ConfigDict(extra="forbid")

    event_id: str = Field(min_length=1, max_length=255)
    event_type: BusinessEventType
    organization_id: UUID
    payload: dict = Field(default_factory=dict)

    @field_validator("event_id")
    @classmethod
    def validate_event_id(cls, value: str) -> str:
        """Reject event IDs containing only whitespace."""

        value = value.strip()

        if not value:
            raise ValueError("Event ID cannot be empty.")

        return value
