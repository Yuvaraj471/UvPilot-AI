from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.dependencies import require_roles
from app.api.v1.auth import get_current_user
from app.core.database import get_db
from app.models.organization_membership import OrganizationMembership
from app.models.user import User
from app.schemas.automation_execution import (
    AutomationExecutionCancel,
    AutomationExecutionCreate,
    AutomationExecutionListResponse,
    AutomationExecutionLogListResponse,
    AutomationExecutionReject,
    AutomationExecutionResponse,
    AutomationExecutionRetry,
    AutomationExecutionStatus,
    AutomationExecutionSummaryResponse,
)
from app.services import automation_execution_service

router = APIRouter(prefix="/automations", tags=["Automation Executions"])

DatabaseSession = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]

CreateExecutionMembership = Annotated[
    OrganizationMembership,
    Depends(require_roles("owner", "admin", "manager")),
]

ReadExecutionMembership = Annotated[
    OrganizationMembership,
    Depends(require_roles("owner", "admin", "manager", "staff")),
]


@router.post(
    "/executions",
    response_model=AutomationExecutionResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_execution(
    execution_data: AutomationExecutionCreate,
    db: DatabaseSession,
    current_user: CurrentUser,
    organization_membership: CreateExecutionMembership,
):
    """Create an automation execution."""

    try:
        return automation_execution_service.create_automation_execution(
            db=db,
            organization_id=organization_membership.organization_id,
            user_id=current_user.id,
            execution_data=execution_data,
        )
    except LookupError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc


@router.post(
    "/executions/{execution_id}/approve",
    response_model=AutomationExecutionResponse,
)
def approve_execution(
    execution_id: UUID,
    db: DatabaseSession,
    current_user: CurrentUser,
    organization_membership: CreateExecutionMembership,
):
    """Approve an automation execution."""

    try:
        return automation_execution_service.approve_automation_execution(
            db=db,
            organization_id=organization_membership.organization_id,
            execution_id=execution_id,
            approver_id=current_user.id,
        )
    except PermissionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc
    except LookupError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc


@router.get(
    "/executions/summary",
    response_model=AutomationExecutionSummaryResponse,
)
def get_execution_summary(
    db: DatabaseSession,
    organization_membership: ReadExecutionMembership,
):
    """Return aggregate execution metrics for the current organization."""

    return automation_execution_service.get_automation_execution_summary(
        db=db,
        organization_id=organization_membership.organization_id,
    )


@router.get(
    "/executions",
    response_model=AutomationExecutionListResponse,
)
def list_executions(
    db: DatabaseSession,
    organization_membership: ReadExecutionMembership,
    skip: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    workflow_id: UUID | None = None,
    execution_status: Annotated[
        AutomationExecutionStatus | None,
        Query(alias="status"),
    ] = None,
):
    """List automation executions for the current organization."""

    items, total = automation_execution_service.list_automation_executions(
        db=db,
        organization_id=organization_membership.organization_id,
        skip=skip,
        limit=limit,
        workflow_id=workflow_id,
        status=execution_status,
    )

    return AutomationExecutionListResponse(
        items=items,
        total=total,
        skip=skip,
        limit=limit,
    )


@router.get(
    "/executions/{execution_id}",
    response_model=AutomationExecutionResponse,
)
def get_execution(
    execution_id: UUID,
    db: DatabaseSession,
    organization_membership: ReadExecutionMembership,
):
    """Retrieve an automation execution."""

    execution = automation_execution_service.get_automation_execution(
        db=db,
        organization_id=organization_membership.organization_id,
        execution_id=execution_id,
    )

    if execution is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Automation execution not found.",
        )

    return execution


@router.get(
    "/executions/{execution_id}/logs",
    response_model=AutomationExecutionLogListResponse,
)
def list_execution_logs(
    execution_id: UUID,
    db: DatabaseSession,
    organization_membership: ReadExecutionMembership,
    skip: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
):
    """List logs for an automation execution."""

    try:
        items, total = automation_execution_service.list_automation_execution_logs(
            db=db,
            organization_id=organization_membership.organization_id,
            execution_id=execution_id,
            skip=skip,
            limit=limit,
        )
    except LookupError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc

    return AutomationExecutionLogListResponse(
        items=items,
        total=total,
        skip=skip,
        limit=limit,
    )


@router.post(
    "/executions/{execution_id}/reject",
    response_model=AutomationExecutionResponse,
)
def reject_execution(
    execution_id: UUID,
    rejection_data: AutomationExecutionReject,
    db: DatabaseSession,
    current_user: CurrentUser,
    organization_membership: CreateExecutionMembership,
):
    """Reject an automation execution."""

    try:
        return automation_execution_service.reject_automation_execution(
            db=db,
            organization_id=organization_membership.organization_id,
            execution_id=execution_id,
            rejector_id=current_user.id,
            reason=rejection_data.reason,
        )
    except PermissionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc
    except LookupError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc


@router.post(
    "/executions/{execution_id}/cancel",
    response_model=AutomationExecutionResponse,
)
def cancel_execution(
    execution_id: UUID,
    db: DatabaseSession,
    current_user: CurrentUser,
    organization_membership: CreateExecutionMembership,
    cancellation_data: AutomationExecutionCancel | None = None,
):
    """Cancel an eligible unstarted automation execution."""

    try:
        return automation_execution_service.cancel_automation_execution(
            db=db,
            organization_id=organization_membership.organization_id,
            execution_id=execution_id,
            cancelled_by=current_user.id,
            reason=cancellation_data.reason if cancellation_data is not None else None,
        )
    except PermissionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc
    except LookupError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc


@router.post(
    "/executions/{execution_id}/retry",
    response_model=AutomationExecutionResponse,
)
def retry_execution(
    execution_id: UUID,
    db: DatabaseSession,
    current_user: CurrentUser,
    organization_membership: CreateExecutionMembership,
    retry_data: AutomationExecutionRetry | None = None,
):
    """Queue an eligible failed automation execution for manual retry."""

    try:
        return automation_execution_service.retry_automation_execution(
            db=db,
            organization_id=organization_membership.organization_id,
            execution_id=execution_id,
            retried_by=current_user.id,
            reason=retry_data.reason if retry_data is not None else None,
        )
    except PermissionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
        ) from exc
    except LookupError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc
