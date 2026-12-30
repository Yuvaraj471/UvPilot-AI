from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.dependencies import require_roles
from app.api.v1.auth import get_current_user
from app.core.database import get_db
from app.core.llm import AIProviderError
from app.core.rate_limit import rate_limit_user
from app.models.organization_membership import OrganizationMembership
from app.models.user import User
from app.schemas.agent import (
    FinanceAgentRequest,
    LeadAgentRequest,
    LeadAgentResponse,
    OperationsAgentRequest,
    ProjectAgentRequest,
    SpecializedAgentResponse,
)
from app.services import ai_agent_service
from app.services.ai_usage_service import AIQuotaExceededError, AIQuotaUnavailableError

router = APIRouter(
    prefix="/agents",
    tags=["AI Agents"],
    dependencies=[Depends(rate_limit_user("specialized_agent_requests"))],
)

DatabaseSession = Annotated[Session, Depends(get_db)]


def _map_agent_error(exc: Exception) -> HTTPException:
    if isinstance(exc, ai_agent_service.AgentResourceNotFoundError):
        return HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        )
    if isinstance(exc, AIQuotaExceededError):
        return HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=str(exc),
            headers={"Retry-After": str(exc.retry_after_seconds)},
        )
    if isinstance(exc, AIQuotaUnavailableError):
        return HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI quota service is temporarily unavailable. Please try again later.",
        )
    if isinstance(exc, AIProviderError):
        return HTTPException(
            status_code=exc.status_code,
            detail=exc.public_message,
        )
    if isinstance(exc, ValueError):
        return HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        )
    raise exc


@router.post(
    "/lead",
    response_model=LeadAgentResponse,
)
def analyze_lead(
    request: LeadAgentRequest,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager")),
    ],
    current_user: Annotated[User, Depends(get_current_user)],
    db: DatabaseSession,
):
    """Run read-only Lead Agent classification for the authenticated organization."""

    try:
        return ai_agent_service.run_lead_agent_for_org(
            db,
            organization_id=membership.organization_id,
            user_id=current_user.id,
            lead_id=request.lead_id,
            enquiry=request.enquiry,
        )
    except (
        ai_agent_service.AgentResourceNotFoundError,
        AIQuotaExceededError,
        AIQuotaUnavailableError,
        AIProviderError,
        ValueError,
    ) as exc:
        raise _map_agent_error(exc) from exc


@router.post(
    "/project",
    response_model=SpecializedAgentResponse,
)
def analyze_projects(
    request: ProjectAgentRequest,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager", "staff")),
    ],
    current_user: Annotated[User, Depends(get_current_user)],
    db: DatabaseSession,
):
    """Run read-only Project Agent analysis for the authenticated organization."""

    try:
        return ai_agent_service.run_project_agent_for_org(
            db,
            organization_id=membership.organization_id,
            user_id=current_user.id,
            project_id=request.project_id,
            start_date=request.start_date,
            end_date=request.end_date,
        )
    except (
        ai_agent_service.AgentResourceNotFoundError,
        AIQuotaExceededError,
        AIQuotaUnavailableError,
        AIProviderError,
        ValueError,
    ) as exc:
        raise _map_agent_error(exc) from exc


@router.post(
    "/finance",
    response_model=SpecializedAgentResponse,
)
def analyze_finance(
    request: FinanceAgentRequest,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager")),
    ],
    current_user: Annotated[User, Depends(get_current_user)],
    db: DatabaseSession,
):
    """Run read-only Finance Agent analysis for the authenticated organization."""

    try:
        return ai_agent_service.run_finance_agent_for_org(
            db,
            organization_id=membership.organization_id,
            user_id=current_user.id,
            start_date=request.start_date,
            end_date=request.end_date,
        )
    except (
        ai_agent_service.AgentResourceNotFoundError,
        AIQuotaExceededError,
        AIQuotaUnavailableError,
        AIProviderError,
        ValueError,
    ) as exc:
        raise _map_agent_error(exc) from exc


@router.post(
    "/operations",
    response_model=SpecializedAgentResponse,
)
def analyze_operations(
    request: OperationsAgentRequest,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager")),
    ],
    current_user: Annotated[User, Depends(get_current_user)],
    db: DatabaseSession,
):
    """Run read-only Operations Agent analysis for the authenticated organization."""

    try:
        return ai_agent_service.run_operations_agent_for_org(
            db,
            organization_id=membership.organization_id,
            user_id=current_user.id,
            start_date=request.start_date,
            end_date=request.end_date,
        )
    except (
        ai_agent_service.AgentResourceNotFoundError,
        AIQuotaExceededError,
        AIQuotaUnavailableError,
        AIProviderError,
        ValueError,
    ) as exc:
        raise _map_agent_error(exc) from exc
