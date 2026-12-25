from app.graph.state import LeadQualificationState


def route_by_priority(state: LeadQualificationState) -> str:
    """Route a lead according to its classification priority."""

    priority = state["priority"]

    if priority not in {"hot", "warm", "cold"}:
        raise ValueError("Lead priority is missing or invalid.")

    return priority
