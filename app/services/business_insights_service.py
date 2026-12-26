import json
from datetime import date
from uuid import UUID

from app.agents.insights_agent import run_insights_agent
from app.schemas.analytics import BusinessInsightsResponse
from app.services.analytics_service import get_business_analytics


def generate_business_insights(
    db,
    organization_id: UUID,
    start_date: date,
    end_date: date,
) -> BusinessInsightsResponse:
    """Generate AI-powered insights from calculated business analytics."""

    analytics = get_business_analytics(
        db=db,
        organization_id=organization_id,
        start_date=start_date,
        end_date=end_date,
    )

    context = json.dumps(
        analytics.model_dump(mode="json"),
        indent=2,
    )

    insights = run_insights_agent(context)

    return BusinessInsightsResponse(
        analytics=analytics,
        insights=insights,
    )
