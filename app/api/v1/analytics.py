from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.dependencies import require_roles
from app.api.v1.auth import get_current_user
from app.core.database import get_db
from app.core.llm import AIProviderError
from app.core.rate_limit import rate_limit_user
from app.models.organization_membership import OrganizationMembership
from app.models.user import User
from app.schemas.analytics import (
    BusinessAnalyticsResponse,
    BusinessInsightsResponse,
)
from app.services import analytics_service, business_insights_service
from app.services.ai_usage_service import (
    AIInsightsUsageResponse,
    AIQuotaExceededError,
    AIQuotaUnavailableError,
    get_organization_ai_usage,
)

router = APIRouter(
    prefix="/analytics",
    tags=["Analytics"],
)

DatabaseSession = Annotated[Session, Depends(get_db)]


@router.get(
    "",
    response_model=BusinessAnalyticsResponse,
)
def get_business_analytics(
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager", "staff")),
    ],
    db: DatabaseSession,
    start_date: Annotated[date, Query()],
    end_date: Annotated[date, Query()],
):
    """Return business analytics for the selected organization."""

    try:
        return analytics_service.get_business_analytics(
            db,
            membership.organization_id,
            start_date,
            end_date,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc


@router.get(
    "/insights",
    response_model=BusinessInsightsResponse,
    dependencies=[Depends(rate_limit_user("ai_insights_requests"))],
)
def get_business_insights(
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager", "staff")),
    ],
    current_user: Annotated[User, Depends(get_current_user)],
    db: DatabaseSession,
    start_date: Annotated[date, Query()],
    end_date: Annotated[date, Query()],
):
    """Return AI-powered business insights for the selected organization."""

    try:
        return business_insights_service.generate_business_insights(
            db=db,
            organization_id=membership.organization_id,
            start_date=start_date,
            end_date=end_date,
            user_id=current_user.id,
        )
    except AIQuotaExceededError as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=str(exc),
            headers={"Retry-After": str(exc.retry_after_seconds)},
        ) from exc
    except AIQuotaUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI insights quota service is temporarily unavailable. Please try again later.",
        ) from exc
    except AIProviderError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail=exc.public_message,
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc


@router.get(
    "/insights/usage",
    response_model=AIInsightsUsageResponse,
)
def get_business_insights_usage(
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager")),
    ],
):
    """Return daily AI insights usage counters scoped strictly to the caller's organization."""

    return get_organization_ai_usage(membership.organization_id)
