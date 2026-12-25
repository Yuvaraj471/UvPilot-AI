from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.automation_execution import AutomationExecution
from app.models.automation_workflow import AutomationWorkflow
from app.schemas.automation_trigger import ScheduledTriggerConfig
from app.services.automation_policy_service import (
    get_automation_action_policy,
)


def get_due_scheduled_workflows(
    db: Session,
    now: datetime | None = None,
) -> list[tuple[AutomationWorkflow, str]]:
    """Find active scheduled workflows that are due for execution."""

    current_time = now or datetime.now(UTC)

    if current_time.tzinfo is None:
        raise ValueError("The current time must be timezone-aware.")

    workflows = db.scalars(
        select(AutomationWorkflow).where(
            AutomationWorkflow.trigger_type == "scheduled",
            AutomationWorkflow.is_active.is_(True),
        )
    ).all()

    due_workflows = []

    for workflow in workflows:
        config = ScheduledTriggerConfig.model_validate(workflow.trigger_config)

        local_time = current_time.astimezone(ZoneInfo(config.timezone))

        is_due = False

        if config.frequency == "hourly":
            is_due = local_time.minute == config.minute

        elif config.frequency == "daily":
            is_due = local_time.strftime("%H:%M") == config.time

        elif config.frequency == "weekly":
            weekday = local_time.strftime("%A").lower()
            is_due = weekday == config.weekday and local_time.strftime("%H:%M") == config.time

        if not is_due:
            continue

        if config.frequency == "hourly":
            occurrence = local_time.strftime("%Y-%m-%dT%H")
        else:
            occurrence = local_time.strftime("%Y-%m-%d")

        trigger_event_id = f"schedule:{config.frequency}:{occurrence}"

        due_workflows.append((workflow, trigger_event_id))

    return due_workflows


def dispatch_due_scheduled_workflows(
    db: Session,
    now: datetime | None = None,
) -> list[AutomationExecution]:
    """Create pending executions for due scheduled workflows."""

    due_workflows = get_due_scheduled_workflows(db, now)
    created_executions = []

    for workflow, trigger_event_id in due_workflows:
        existing_execution = db.scalar(
            select(AutomationExecution).where(
                AutomationExecution.organization_id == workflow.organization_id,
                AutomationExecution.workflow_id == workflow.id,
                AutomationExecution.trigger_event_id == trigger_event_id,
            )
        )

        if existing_execution is not None:
            continue

        try:
            policy = get_automation_action_policy(workflow.workflow_config)
        except ValueError:
            continue

        execution = AutomationExecution(
            organization_id=workflow.organization_id,
            workflow_id=workflow.id,
            status=("awaiting_approval" if policy["requires_approval"] else "pending"),
            requires_approval=policy["requires_approval"],
            risk_level=policy["risk_level"],
            trigger_event_id=trigger_event_id,
            input_data={
                "trigger_type": "scheduled",
                "schedule": workflow.trigger_config,
            },
        )

        db.add(execution)

        try:
            db.flush()
        except IntegrityError:
            db.rollback()
            duplicate = db.scalar(
                select(AutomationExecution).where(
                    AutomationExecution.organization_id == workflow.organization_id,
                    AutomationExecution.workflow_id == workflow.id,
                    AutomationExecution.trigger_event_id == trigger_event_id,
                )
            )
            if duplicate is not None:
                continue
            raise

        db.refresh(execution)
        created_executions.append(execution)

    return created_executions
