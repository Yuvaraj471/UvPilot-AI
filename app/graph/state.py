from typing import Literal, TypedDict

LeadPriority = Literal["hot", "warm", "cold"]


class LeadQualificationState(TypedDict):
    """Represent the shared state of the lead qualification graph."""

    enquiry: str
    priority: LeadPriority | None
    reasoning: str | None
    confidence: float | None
    recommendation: str | None
