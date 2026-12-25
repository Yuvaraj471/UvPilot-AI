from app.schemas.ai import LeadClassificationResponse
from app.services.ai_service import classify_lead_enquiry


def run_lead_agent(enquiry: str) -> LeadClassificationResponse:
    """Analyze and classify a customer enquiry."""

    return classify_lead_enquiry(enquiry)
