from app.graph.state import LeadQualificationState


def handle_hot_lead(state: LeadQualificationState) -> dict:
    """Recommend immediate follow-up for a hot lead."""

    return {"recommendation": "Prioritize this lead and prepare an immediate quotation."}


def handle_warm_lead(state: LeadQualificationState) -> dict:
    """Recommend follow-up for a warm lead."""

    return {"recommendation": "Schedule a follow-up and provide relevant product information."}


def handle_cold_lead(state: LeadQualificationState) -> dict:
    """Recommend nurturing a cold lead."""

    return {"recommendation": "Add this lead to a long-term nurturing campaign."}
