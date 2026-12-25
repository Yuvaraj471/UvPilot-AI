from app.graph.state import LeadQualificationState
from app.services.ai_service import classify_lead_enquiry


def classify_lead_node(state: LeadQualificationState) -> dict:
    """Classify a customer enquiry using the Gemini service."""

    result = classify_lead_enquiry(state["enquiry"])

    return {
        "priority": result.priority,
        "reasoning": result.reasoning,
        "confidence": result.confidence,
    }
