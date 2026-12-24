from unittest.mock import Mock, patch

import pytest

from app.schemas.ai import LeadClassificationResponse
from app.services.ai_service import classify_lead_enquiry


@pytest.fixture
def mock_classification_result():
    return LeadClassificationResponse(
        priority="hot",
        reasoning="The customer has an urgent bulk purchase requirement.",
        confidence=0.95,
    )


@patch("app.services.ai_service.get_lead_classification_chain")
def test_classify_lead_enquiry_success(
    mock_get_chain,
    mock_classification_result,
):
    mock_chain = Mock()
    mock_chain.invoke.return_value = mock_classification_result
    mock_get_chain.return_value = mock_chain

    result = classify_lead_enquiry("We need 50 laptops urgently. Please send a quotation.")

    assert isinstance(result, LeadClassificationResponse)
    assert result.priority == "hot"
    assert result.confidence == 0.95

    mock_chain.invoke.assert_called_once_with(
        {"enquiry": "We need 50 laptops urgently. Please send a quotation."}
    )


@patch("app.services.ai_service.get_lead_classification_chain")
def test_classify_lead_enquiry_propagates_errors(mock_get_chain):
    mock_chain = Mock()
    mock_chain.invoke.side_effect = RuntimeError("Gemini API unavailable")
    mock_get_chain.return_value = mock_chain

    with pytest.raises(RuntimeError, match="Gemini API unavailable"):
        classify_lead_enquiry("We need 50 laptops urgently.")
