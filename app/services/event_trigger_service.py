from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.automation_execution import AutomationExecution
from app.models.automation_workflow import AutomationWorkflow
from app.schemas.automation_trigger import EventTriggerConfig
from app.schemas.business_event import BusinessEvent
from app.services.automation_policy_service import (
    get_automation_action_policy,
)


def dispatch_business_event(
    db: Session,
    event: BusinessEvent,
) -> list[AutomationExecution]:
    """Create pending executions for workflows matching a business event."""

    workflows = db.scalars(
        select(AutomationWorkflow).where(
            AutomationWorkflow.organization_id == event.organization_id,
            AutomationWorkflow.trigger_type == "event",
            AutomationWorkflow.is_active.is_(True),
        )
    ).all()

    created_executions = []

    for workflow in workflows:
        config = EventTriggerConfig.model_validate(workflow.trigger_config)

        if config.event != event.event_type:
            continue

        existing_execution = db.scalar(
            select(AutomationExecution.id).where(
                AutomationExecution.organization_id == event.organization_id,
                AutomationExecution.workflow_id == workflow.id,
                AutomationExecution.trigger_event_id == event.event_id,
            )
        )

        if existing_execution is not None:
            continue

        try:
            policy = get_automation_action_policy(workflow.workflow_config)
        except ValueError:
            continue

        execution = AutomationExecution(
            organization_id=event.organization_id,
            workflow_id=workflow.id,
            status=("awaiting_approval" if policy["requires_approval"] else "pending"),
            requires_approval=policy["requires_approval"],
            risk_level=policy["risk_level"],
            trigger_event_id=event.event_id,
            input_data={
                "trigger_type": "event",
                "event_id": event.event_id,
                "event_type": event.event_type,
                "payload": event.payload,
            },
        )

        db.add(execution)

        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            duplicate = db.scalar(
                select(AutomationExecution.id).where(
                    AutomationExecution.organization_id == event.organization_id,
                    AutomationExecution.workflow_id == workflow.id,
                    AutomationExecution.trigger_event_id == event.event_id,
                )
            )
            if duplicate is not None:
                continue
            raise
        except Exception:
            db.rollback()
            raise

        db.refresh(execution)
        created_executions.append(execution)

    return created_executions
