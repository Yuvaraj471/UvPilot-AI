from datetime import date
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.agent import AgentAnalysisResponse


class FinancialMetric(BaseModel):
    """Represent financial metrics for one currency."""

    currency: str = Field(min_length=3, max_length=3)
    collected_revenue: Decimal = Field(ge=0)
    invoiced_revenue: Decimal = Field(ge=0)
    outstanding_balance: Decimal = Field(ge=0)
    total_expenses: Decimal = Field(ge=0)
    net_cash_flow: Decimal


class FinancialAnalyticsResponse(BaseModel):
    """Represent financial analytics for an organization."""

    start_date: date
    end_date: date
    currencies: list[FinancialMetric]


class LeadAnalyticsResponse(BaseModel):
    """Represent lead conversion metrics."""

    total_leads: int = Field(ge=0)
    converted_leads: int = Field(ge=0)
    conversion_rate: float = Field(ge=0, le=100)


class ProjectAnalyticsResponse(BaseModel):
    """Represent project performance metrics."""

    total_projects: int = Field(ge=0)
    active_projects: int = Field(ge=0)
    completed_projects: int = Field(ge=0)
    overdue_projects: int = Field(ge=0)


class TaskAnalyticsResponse(BaseModel):
    """Represent task performance metrics."""

    total_tasks: int = Field(ge=0)
    completed_tasks: int = Field(ge=0)
    pending_tasks: int = Field(ge=0)
    overdue_tasks: int = Field(ge=0)


class BusinessAnalyticsResponse(BaseModel):
    """Represent combined business performance analytics."""

    organization_id: UUID
    start_date: date
    end_date: date
    financial: list[FinancialMetric]
    leads: LeadAnalyticsResponse
    projects: ProjectAnalyticsResponse
    tasks: TaskAnalyticsResponse


class BusinessInsightsResponse(BaseModel):
    """Represent business analytics with AI-generated insights."""

    analytics: BusinessAnalyticsResponse
    insights: AgentAnalysisResponse
