from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.dependencies import require_roles
from app.core.database import get_db
from app.models.organization_membership import OrganizationMembership
from app.schemas.analytics import (
    BusinessAnalyticsResponse,
    BusinessInsightsResponse,
)
from app.services import analytics_service, business_insights_service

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
)
def get_business_insights(
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager", "staff")),
    ],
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
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc
