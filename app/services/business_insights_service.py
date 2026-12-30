import json
from datetime import date
from uuid import UUID

from app.agents.insights_agent import run_insights_agent
from app.core.llm import classify_ai_provider_error
from app.core.logging import get_logger
from app.schemas.analytics import BusinessInsightsResponse
from app.services.ai_usage_service import (
    build_insights_cache_key,
    enforce_ai_quota,
    get_cached_insights,
    record_generation_success,
    store_cached_insights,
)
from app.services.analytics_service import get_business_analytics

logger = get_logger(__name__)


def generate_business_insights(
    db,
    organization_id: UUID,
    start_date: date,
    end_date: date,
    *,
    user_id: UUID | None = None,
) -> BusinessInsightsResponse:
    """Generate AI-powered insights from calculated business analytics.

    Uses strictly org-isolated analytics-hash caching so cache hits bypass
    upstream Gemini calls and do not consume generation quota.
    """

    analytics = get_business_analytics(
        db=db,
        organization_id=organization_id,
        start_date=start_date,
        end_date=end_date,
    )

    analytics_payload = analytics.model_dump(mode="json")
    cache_key, _ = build_insights_cache_key(
        organization_id=organization_id,
        start_date=start_date.isoformat(),
        end_date=end_date.isoformat(),
        analytics_payload=analytics_payload,
    )

    cached_insights = get_cached_insights(
        cache_key=cache_key,
        organization_id=organization_id,
    )
    if cached_insights is not None:
        return BusinessInsightsResponse(
            analytics=analytics,
            insights=cached_insights,
        )

    enforce_ai_quota(organization_id=organization_id, user_id=user_id)

    context = json.dumps(analytics_payload, indent=2)

    try:
        insights = run_insights_agent(context)
    except Exception as exc:
        classified = classify_ai_provider_error(exc)
        if classified is not None:
            logger.warning(
                "AI insights provider error (code=%s status=%s provider_status=%s "
                "error_type=%s org_id=%s).",
                classified.code,
                classified.status_code,
                classified.provider_status_code,
                type(exc).__name__,
                organization_id,
                extra={
                    "error_code": classified.code,
                    "status_code": classified.status_code,
                    "provider_status_code": classified.provider_status_code,
                    "error_type": type(exc).__name__,
                    "organization_id": str(organization_id),
                },
            )
            raise classified from exc
        raise

    record_generation_success(organization_id=organization_id)
    store_cached_insights(
        cache_key=cache_key,
        organization_id=organization_id,
        insights=insights,
    )

    return BusinessInsightsResponse(
        analytics=analytics,
        insights=insights,
    )
