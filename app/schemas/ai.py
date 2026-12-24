from typing import Literal

from pydantic import BaseModel, Field, field_validator

LeadPriority = Literal["hot", "warm", "cold"]


class LeadClassificationRequest(BaseModel):
    """Validate an enquiry submitted for AI classification."""

    enquiry: str = Field(min_length=10, max_length=5000)

    @field_validator("enquiry")
    @classmethod
    def validate_enquiry(cls, value: str) -> str:
        value = value.strip()

        if len(value) < 10:
            raise ValueError("Enquiry must contain at least 10 characters.")

        return value


class LeadClassificationResponse(BaseModel):
    """Represent the AI-generated lead classification."""

    priority: LeadPriority
    reasoning: str = Field(min_length=10, max_length=1000)
    confidence: float = Field(ge=0.0, le=1.0)
