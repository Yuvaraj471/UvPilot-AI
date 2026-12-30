from datetime import date
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.ai import LeadClassificationResponse

MAX_AGENT_DATE_RANGE_DAYS = 366


class AgentAnalysisResponse(BaseModel):
    """Represent structured analysis from a specialized AI agent."""

    summary: str = Field(min_length=10, max_length=2000)
    findings: list[str] = Field(min_length=1, max_length=20)
    recommendations: list[str] = Field(min_length=1, max_length=20)
    confidence: float = Field(ge=0.0, le=1.0)


def _validate_optional_date_range(start_date: date | None, end_date: date | None) -> None:
    if (start_date is None) != (end_date is None):
        raise ValueError("Both start_date and end_date must be provided together.")
    if start_date is not None and end_date is not None:
        if start_date > end_date:
            raise ValueError("start_date cannot be after end_date.")
        if (end_date - start_date).days + 1 > MAX_AGENT_DATE_RANGE_DAYS:
            raise ValueError(f"Date range cannot exceed {MAX_AGENT_DATE_RANGE_DAYS} days.")
        if end_date == date.max:
            raise ValueError("end_date is out of supported range.")


class LeadAgentRequest(BaseModel):
    """Request lead qualification by org-owned lead_id or bounded enquiry text."""

    model_config = ConfigDict(extra="forbid")

    lead_id: UUID | None = None
    enquiry: str | None = Field(default=None, min_length=10, max_length=5000)

    @model_validator(mode="after")
    def validate_single_input(self) -> "LeadAgentRequest":
        has_lead = self.lead_id is not None
        has_enquiry = self.enquiry is not None
        if has_lead == has_enquiry:
            raise ValueError("Provide exactly one of 'lead_id' or 'enquiry'.")
        if self.enquiry is not None:
            normalized = self.enquiry.strip()
            if len(normalized) < 10:
                raise ValueError("Enquiry must contain at least 10 non-whitespace characters.")
            self.enquiry = normalized
        return self


class ProjectAgentRequest(BaseModel):
    """Request read-only project health and task bottleneck analysis."""

    model_config = ConfigDict(extra="forbid")

    project_id: UUID | None = None
    start_date: date | None = None
    end_date: date | None = None

    @model_validator(mode="after")
    def validate_range(self) -> "ProjectAgentRequest":
        _validate_optional_date_range(self.start_date, self.end_date)
        return self


class FinanceAgentRequest(BaseModel):
    """Request read-only multi-currency financial analysis for a bounded date range."""

    model_config = ConfigDict(extra="forbid")

    start_date: date
    end_date: date

    @model_validator(mode="after")
    def validate_range(self) -> "FinanceAgentRequest":
        _validate_optional_date_range(self.start_date, self.end_date)
        return self


class OperationsAgentRequest(BaseModel):
    """Request read-only operational workload and execution backlog analysis."""

    model_config = ConfigDict(extra="forbid")

    start_date: date | None = None
    end_date: date | None = None

    @model_validator(mode="after")
    def validate_range(self) -> "OperationsAgentRequest":
        _validate_optional_date_range(self.start_date, self.end_date)
        return self


class LeadAgentResponse(BaseModel):
    """Structured advisory response from the Lead Agent."""

    agent: Literal["lead"] = "lead"
    organization_id: UUID
    lead_id: UUID | None = None
    classification: LeadClassificationResponse


class SpecializedAgentResponse(BaseModel):
    """Structured advisory response from Project, Finance, or Operations agents."""

    agent: Literal["project", "finance", "operations"]
    organization_id: UUID
    scope: dict[str, Any] = Field(default_factory=dict)
    analysis: AgentAnalysisResponse
