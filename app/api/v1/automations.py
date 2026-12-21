from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.dependencies import require_roles
from app.api.v1.auth import get_current_user
from app.core.database import get_db
from app.models.user import User
from app.schemas.automation_workflow import (
    AutomationTriggerType,
    AutomationWorkflowCreate,
    AutomationWorkflowListResponse,
    AutomationWorkflowResponse,
    AutomationWorkflowUpdate,
)
from app.services import automation_workflow_service

router = APIRouter(prefix="/automations", tags=["Automations"])

DatabaseSession = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]

CreateAutomationMembership = Depends(require_roles("owner", "admin", "manager"))
ManageAutomationMembership = Depends(require_roles("owner", "admin", "manager"))
ReadAutomationMembership = Depends(require_roles("owner", "admin", "manager", "staff"))


@router.post(
    "",
    response_model=AutomationWorkflowResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_automation(
    workflow_data: AutomationWorkflowCreate,
    db: DatabaseSession,
    current_user: CurrentUser,
    membership=CreateAutomationMembership,
):
    try:
        return automation_workflow_service.create_automation_workflow(
            db=db,
            organization_id=membership.organization_id,
            user_id=current_user.id,
            workflow_data=workflow_data,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc
    except IntegrityError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Automation workflow could not be created.",
        ) from exc


@router.get("", response_model=AutomationWorkflowListResponse)
def list_automations(
    db: DatabaseSession,
    membership=ReadAutomationMembership,
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=20, ge=1, le=100),
    search: str | None = Query(default=None, max_length=150),
    trigger_type: AutomationTriggerType | None = None,
    is_active: bool | None = None,
):
    workflows, total = automation_workflow_service.list_automation_workflows(
        db=db,
        organization_id=membership.organization_id,
        skip=skip,
        limit=limit,
        search=search,
        trigger_type=trigger_type,
        is_active=is_active,
    )

    return AutomationWorkflowListResponse(
        items=workflows,
        total=total,
        skip=skip,
        limit=limit,
    )


@router.get("/{workflow_id}", response_model=AutomationWorkflowResponse)
def get_automation(
    workflow_id: UUID,
    db: DatabaseSession,
    membership=ReadAutomationMembership,
):
    workflow = automation_workflow_service.get_automation_workflow(
        db=db,
        organization_id=membership.organization_id,
        workflow_id=workflow_id,
    )

    if workflow is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Automation workflow not found.",
        )

    return workflow


@router.patch("/{workflow_id}", response_model=AutomationWorkflowResponse)
def update_automation(
    workflow_id: UUID,
    update_data: AutomationWorkflowUpdate,
    db: DatabaseSession,
    membership=ManageAutomationMembership,
):
    workflow = automation_workflow_service.get_automation_workflow(
        db=db,
        organization_id=membership.organization_id,
        workflow_id=workflow_id,
    )

    if workflow is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Automation workflow not found.",
        )

    try:
        return automation_workflow_service.update_automation_workflow(
            db=db,
            workflow=workflow,
            update_data=update_data,
            organization_id=membership.organization_id,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc
    except IntegrityError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Automation workflow could not be updated.",
        ) from exc


def _set_automation_active(
    workflow_id: UUID,
    is_active: bool,
    db: Session,
    organization_id: UUID,
):
    workflow = automation_workflow_service.get_automation_workflow(
        db=db,
        organization_id=organization_id,
        workflow_id=workflow_id,
    )

    if workflow is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Automation workflow not found.",
        )

    try:
        return automation_workflow_service.set_automation_workflow_active(
            db=db,
            workflow=workflow,
            organization_id=organization_id,
            is_active=is_active,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc


@router.post(
    "/{workflow_id}/activate",
    response_model=AutomationWorkflowResponse,
)
def activate_automation(
    workflow_id: UUID,
    db: DatabaseSession,
    membership=ManageAutomationMembership,
):
    return _set_automation_active(
        workflow_id=workflow_id,
        is_active=True,
        db=db,
        organization_id=membership.organization_id,
    )


@router.post(
    "/{workflow_id}/deactivate",
    response_model=AutomationWorkflowResponse,
)
def deactivate_automation(
    workflow_id: UUID,
    db: DatabaseSession,
    membership=ManageAutomationMembership,
):
    return _set_automation_active(
        workflow_id=workflow_id,
        is_active=False,
        db=db,
        organization_id=membership.organization_id,
    )
