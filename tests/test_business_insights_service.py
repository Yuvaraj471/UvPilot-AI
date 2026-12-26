import json
from datetime import date
from uuid import uuid4

from app.schemas.agent import AgentAnalysisResponse
from app.schemas.analytics import (
    BusinessAnalyticsResponse,
    BusinessInsightsResponse,
    FinancialMetric,
    LeadAnalyticsResponse,
    ProjectAnalyticsResponse,
    TaskAnalyticsResponse,
)
from app.services import business_insights_service


def test_generate_business_insights(monkeypatch):
    organization_id = uuid4()
    start_date = date(2026, 1, 1)
    end_date = date(2026, 12, 31)

    analytics = BusinessAnalyticsResponse(
        organization_id=organization_id,
        start_date=start_date,
        end_date=end_date,
        financial=[
            FinancialMetric(
                currency="INR",
                collected_revenue="100000",
                invoiced_revenue="120000",
                outstanding_balance="20000",
                total_expenses="40000",
                net_cash_flow="60000",
            )
        ],
        leads=LeadAnalyticsResponse(
            total_leads=100,
            converted_leads=25,
            conversion_rate=25.0,
        ),
        projects=ProjectAnalyticsResponse(
            total_projects=20,
            active_projects=8,
            completed_projects=10,
            overdue_projects=2,
        ),
        tasks=TaskAnalyticsResponse(
            total_tasks=200,
            completed_tasks=150,
            pending_tasks=40,
            overdue_tasks=10,
        ),
    )

    insights = AgentAnalysisResponse(
        summary="Business performance is positive.",
        findings=["Revenue exceeds expenses."],
        recommendations=["Follow up on outstanding invoices."],
        confidence=0.95,
    )

    captured = {}

    def mock_get_business_analytics(
        db,
        organization_id,
        start_date,
        end_date,
    ):
        captured["analytics_args"] = (
            db,
            organization_id,
            start_date,
            end_date,
        )
        return analytics

    def mock_run_insights_agent(context):
        captured["context"] = json.loads(context)
        return insights

    monkeypatch.setattr(
        business_insights_service,
        "get_business_analytics",
        mock_get_business_analytics,
    )
    monkeypatch.setattr(
        business_insights_service,
        "run_insights_agent",
        mock_run_insights_agent,
    )

    db = object()

    result = business_insights_service.generate_business_insights(
        db=db,
        organization_id=organization_id,
        start_date=start_date,
        end_date=end_date,
    )

    assert isinstance(result, BusinessInsightsResponse)
    assert result.analytics == analytics
    assert result.insights == insights

    assert captured["analytics_args"] == (
        db,
        organization_id,
        start_date,
        end_date,
    )

    assert captured["context"]["leads"]["total_leads"] == 100
    assert captured["context"]["financial"][0]["currency"] == "INR"
