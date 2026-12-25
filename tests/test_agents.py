import pytest

from app.agents import (
    base,
    finance_agent,
    insights_agent,
    lead_agent,
    operations_agent,
    project_agent,
)
from app.schemas.agent import AgentAnalysisResponse
from app.schemas.ai import LeadClassificationResponse


@pytest.fixture
def analysis_response():
    return AgentAnalysisResponse(
        summary="The business is performing steadily.",
        findings=["Some tasks require attention."],
        recommendations=["Review pending tasks."],
        confidence=0.95,
    )


def test_run_agent_invokes_chain_with_context(monkeypatch, analysis_response):
    context = "Project Alpha has three pending tasks."
    captured = {}

    class FakeChain:
        def invoke(self, payload):
            captured["payload"] = payload
            return analysis_response

    def fake_get_agent_chain(system_prompt, response_schema):
        captured["system_prompt"] = system_prompt
        captured["response_schema"] = response_schema
        return FakeChain()

    monkeypatch.setattr(base, "get_agent_chain", fake_get_agent_chain)

    result = base.run_agent(
        system_prompt="You are a business analyst.",
        context=context,
        response_schema=AgentAnalysisResponse,
    )

    assert result == analysis_response
    assert captured["system_prompt"] == "You are a business analyst."
    assert captured["response_schema"] is AgentAnalysisResponse
    assert captured["payload"] == {"context": context}


@pytest.mark.parametrize(
    ("agent_module", "runner_name"),
    [
        (project_agent, "run_project_agent"),
        (finance_agent, "run_finance_agent"),
        (operations_agent, "run_operations_agent"),
        (insights_agent, "run_insights_agent"),
    ],
)
def test_specialized_agent_uses_shared_foundation(
    monkeypatch,
    analysis_response,
    agent_module,
    runner_name,
):
    context = "Sample business information."
    captured = {}

    def fake_run_agent(system_prompt, context, response_schema):
        captured["system_prompt"] = system_prompt
        captured["context"] = context
        captured["response_schema"] = response_schema
        return analysis_response

    monkeypatch.setattr(agent_module, "run_agent", fake_run_agent)

    runner = getattr(agent_module, runner_name)
    result = runner(context)

    assert result == analysis_response
    assert captured["system_prompt"]
    assert captured["context"] == context
    assert captured["response_schema"] is AgentAnalysisResponse


def test_lead_agent_uses_existing_classification_service(monkeypatch):
    expected_response = LeadClassificationResponse(
        priority="hot",
        reasoning="The customer has strong purchase intent.",
        confidence=0.95,
    )
    captured = {}

    def fake_classify_lead_enquiry(enquiry):
        captured["enquiry"] = enquiry
        return expected_response

    monkeypatch.setattr(
        lead_agent,
        "classify_lead_enquiry",
        fake_classify_lead_enquiry,
    )

    enquiry = "We need 100 units urgently. Please send a quotation."

    result = lead_agent.run_lead_agent(enquiry)

    assert result == expected_response
    assert captured["enquiry"] == enquiry
