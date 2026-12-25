from pydantic import BaseModel, Field


class AgentAnalysisResponse(BaseModel):
    """Represent structured analysis from a specialized AI agent."""

    summary: str = Field(min_length=10, max_length=2000)
    findings: list[str] = Field(min_length=1, max_length=20)
    recommendations: list[str] = Field(min_length=1, max_length=20)
    confidence: float = Field(ge=0.0, le=1.0)
