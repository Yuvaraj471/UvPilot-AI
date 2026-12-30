import logging
from copy import deepcopy

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.automation_execution import AutomationExecution
from app.models.automation_workflow import AutomationWorkflow
from app.schemas.automation_action import validate_action_configuration
from app.schemas.automation_trigger import EventTriggerConfig
from app.schemas.business_event import BusinessEvent
from app.services.automation_policy_service import (
    get_automation_action_policy,
)

logger = logging.getLogger(__name__)


def dispatch_business_event(
    db: Session,
    event: BusinessEvent,
    *,
    commit: bool = True,
) -> list[AutomationExecution]:
    """Create executions for active workflows matching a business event.

    When ``commit=False``, executions participate in the caller's active
    database transaction without committing or rolling back the outer session.
    Unexpected errors propagate so the caller can roll back atomically.
    """

    workflows = db.scalars(
        select(AutomationWorkflow).where(
            AutomationWorkflow.organization_id == event.organization_id,
            AutomationWorkflow.trigger_type == "event",
            AutomationWorkflow.is_active.is_(True),
        )
    ).all()

    created_executions: list[AutomationExecution] = []

    for workflow in workflows:
        workflow_id = workflow.id
        organization_id = event.organization_id

        try:
            try:
                config = EventTriggerConfig.model_validate(workflow.trigger_config)
            except (ValidationError, ValueError) as exc:
                logger.warning(
                    "Skipping event workflow %s (org %s, event_type=%s) with invalid "
                    "trigger config (error_type=%s).",
                    workflow_id,
                    organization_id,
                    event.event_type,
                    type(exc).__name__,
                )
                continue

            if config.event != event.event_type:
                continue

            existing_execution = db.scalar(
                select(AutomationExecution.id).where(
                    AutomationExecution.organization_id == organization_id,
                    AutomationExecution.workflow_id == workflow_id,
                    AutomationExecution.trigger_event_id == event.event_id,
                )
            )

            if existing_execution is not None:
                continue

            try:
                action_config = validate_action_configuration(workflow.workflow_config)
                policy = get_automation_action_policy(action_config)
            except ValueError as exc:
                logger.warning(
                    "Skipping event workflow %s (org %s, event_type=%s) with invalid "
                    "action policy (error_type=%s).",
                    workflow_id,
                    organization_id,
                    event.event_type,
                    type(exc).__name__,
                )
                continue

            execution = AutomationExecution(
                organization_id=organization_id,
                workflow_id=workflow_id,
                status=("awaiting_approval" if policy["requires_approval"] else "pending"),
                requires_approval=policy["requires_approval"],
                risk_level=policy["risk_level"],
                trigger_event_id=event.event_id,
                action_snapshot=deepcopy(action_config),
                input_data={
                    "trigger_type": "event",
                    "event_id": event.event_id,
                    "event_type": event.event_type,
                    "payload": deepcopy(event.payload),
                },
            )

            try:
                with db.begin_nested():
                    db.add(execution)
                    db.flush()
            except IntegrityError:
                duplicate = db.scalar(
                    select(AutomationExecution.id).where(
                        AutomationExecution.organization_id == organization_id,
                        AutomationExecution.workflow_id == workflow_id,
                        AutomationExecution.trigger_event_id == event.event_id,
                    )
                )
                if duplicate is not None:
                    continue
                logger.error(
                    "Integrity error dispatching event workflow %s (org %s, event_type=%s).",
                    workflow_id,
                    organization_id,
                    event.event_type,
                )
                if not commit:
                    raise
                continue

            if commit:
                db.commit()
                db.refresh(execution)

            created_executions.append(execution)
        except Exception as exc:
            if not commit:
                raise
            db.rollback()
            logger.error(
                "Failed to dispatch event workflow %s (org %s, event_type=%s, error_type=%s).",
                workflow_id,
                organization_id,
                event.event_type,
                type(exc).__name__,
            )
            continue

    return created_executions
