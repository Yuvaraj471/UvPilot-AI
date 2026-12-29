from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.automation_workflow import AutomationWorkflow
from app.models.organization_membership import OrganizationMembership
from app.schemas.automation_action import validate_action_configuration
from app.schemas.automation_trigger import validate_trigger_configuration
from app.schemas.automation_workflow import (
    AutomationWorkflowCreate,
    AutomationWorkflowUpdate,
)
from app.services.automation_policy_service import get_automation_action_policy


def _validate_active_member(
    db: Session,
    organization_id: UUID,
    user_id: UUID,
) -> None:
    """Ensure the user is an active member of the organization."""

    statement = select(OrganizationMembership.id).where(
        OrganizationMembership.organization_id == organization_id,
        OrganizationMembership.user_id == user_id,
        OrganizationMembership.is_active.is_(True),
    )

    if db.scalar(statement) is None:
        raise ValueError("User is not an active organization member.")


def create_automation_workflow(
    db: Session,
    organization_id: UUID,
    user_id: UUID,
    workflow_data: AutomationWorkflowCreate,
) -> AutomationWorkflow:
    """Create an automation workflow within an organization."""

    _validate_active_member(db, organization_id, user_id)

    workflow_values = workflow_data.model_dump()
    workflow_values["trigger_config"] = validate_trigger_configuration(
        workflow_values["trigger_type"],
        workflow_values["trigger_config"],
    )
    workflow_values["workflow_config"] = validate_action_configuration(
        workflow_values["workflow_config"]
    )
    get_automation_action_policy(workflow_values["workflow_config"])

    workflow = AutomationWorkflow(
        **workflow_values,
        organization_id=organization_id,
        created_by=user_id,
    )

    try:
        db.add(workflow)
        db.commit()
        db.refresh(workflow)
    except Exception:
        db.rollback()
        raise

    return workflow


def get_automation_workflow(
    db: Session,
    organization_id: UUID,
    workflow_id: UUID,
) -> AutomationWorkflow | None:
    """Retrieve a workflow belonging to the specified organization."""

    statement = select(AutomationWorkflow).where(
        AutomationWorkflow.id == workflow_id,
        AutomationWorkflow.organization_id == organization_id,
    )

    return db.scalar(statement)


def list_automation_workflows(
    db: Session,
    organization_id: UUID,
    skip: int = 0,
    limit: int = 20,
    search: str | None = None,
    trigger_type: str | None = None,
    is_active: bool | None = None,
) -> tuple[list[AutomationWorkflow], int]:
    """Return paginated workflows belonging to an organization."""

    filters = [
        AutomationWorkflow.organization_id == organization_id,
    ]

    if search:
        search_term = f"%{search.strip()}%"
        filters.append(AutomationWorkflow.name.ilike(search_term))

    if trigger_type:
        filters.append(AutomationWorkflow.trigger_type == trigger_type)

    if is_active is not None:
        filters.append(AutomationWorkflow.is_active.is_(is_active))

    items_statement = (
        select(AutomationWorkflow)
        .where(*filters)
        .order_by(AutomationWorkflow.created_at.desc())
        .offset(skip)
        .limit(limit)
    )

    count_statement = select(func.count()).select_from(AutomationWorkflow).where(*filters)

    items = list(db.scalars(items_statement).all())
    total = db.scalar(count_statement) or 0

    return items, total


def update_automation_workflow(
    db: Session,
    workflow: AutomationWorkflow,
    update_data: AutomationWorkflowUpdate,
    organization_id: UUID,
) -> AutomationWorkflow:
    """Update an existing organization workflow."""

    if workflow.organization_id != organization_id:
        raise ValueError("Workflow does not belong to this organization.")

    changes = update_data.model_dump(exclude_unset=True)

    for field in ("name", "trigger_type", "trigger_config", "workflow_config"):
        if field in changes and changes[field] is None:
            raise ValueError(f"{field} cannot be null.")

    final_trigger_type = changes.get("trigger_type", workflow.trigger_type)
    final_trigger_config = changes.get("trigger_config", workflow.trigger_config)

    changes["trigger_config"] = validate_trigger_configuration(
        final_trigger_type,
        final_trigger_config,
    )
    final_workflow_config = changes.get("workflow_config", workflow.workflow_config)
    validated_workflow_config = validate_action_configuration(final_workflow_config)
    if "workflow_config" in changes:
        changes["workflow_config"] = validated_workflow_config
    get_automation_action_policy(validated_workflow_config)

    for field, value in changes.items():
        setattr(workflow, field, value)

    try:
        db.commit()
        db.refresh(workflow)
    except Exception:
        db.rollback()
        raise

    return workflow


def set_automation_workflow_active(
    db: Session,
    workflow: AutomationWorkflow,
    organization_id: UUID,
    is_active: bool,
) -> AutomationWorkflow:
    """Activate or deactivate a workflow without deleting its history."""

    if workflow.organization_id != organization_id:
        raise ValueError("Workflow does not belong to this organization.")

    workflow.is_active = is_active

    try:
        db.commit()
        db.refresh(workflow)
    except Exception:
        db.rollback()
        raise

    return workflow
