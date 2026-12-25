from unittest.mock import patch

import pytest

from app.graph.lead_qualification_graph import build_lead_qualification_graph
from app.schemas.ai import LeadClassificationResponse


@pytest.mark.parametrize(
    ("priority", "recommendation"),
    [
        (
            "hot",
            "Prioritize this lead and prepare an immediate quotation.",
        ),
        (
            "warm",
            "Schedule a follow-up and provide relevant product information.",
        ),
        (
            "cold",
            "Add this lead to a long-term nurturing campaign.",
        ),
    ],
)
def test_lead_qualification_graph_routing(priority, recommendation):
    mock_result = LeadClassificationResponse(
        priority=priority,
        reasoning="Customer enquiry classification.",
        confidence=0.90,
    )

    with patch(
        "app.graph.nodes.classify_lead_enquiry",
        return_value=mock_result,
    ):
        graph = build_lead_qualification_graph()

        result = graph.invoke(
            {
                "enquiry": "I am interested in learning more about your products.",
                "priority": None,
                "reasoning": None,
                "confidence": None,
                "recommendation": None,
            }
        )

    assert result["priority"] == priority
    assert result["recommendation"] == recommendation
    assert result["confidence"] == 0.90
