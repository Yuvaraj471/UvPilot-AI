from copy import deepcopy
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.automation_execution import AutomationExecution
from app.models.automation_execution_log import AutomationExecutionLog
from app.models.automation_workflow import AutomationWorkflow
from app.models.organization_membership import OrganizationMembership
from app.schemas.automation_action import validate_action_configuration
from app.schemas.automation_execution import AutomationExecutionCreate
from app.services.automation_policy_service import get_automation_action_policy


def _validate_active_member(
    db: Session,
    organization_id: UUID,
    user_id: UUID,
) -> None:
    """Ensure the user is an active organization member."""

    statement = select(OrganizationMembership.id).where(
        OrganizationMembership.organization_id == organization_id,
        OrganizationMembership.user_id == user_id,
        OrganizationMembership.is_active.is_(True),
    )

    if db.scalar(statement) is None:
        raise ValueError("User is not an active organization member.")


def _validate_approver(
    db: Session,
    organization_id: UUID,
    user_id: UUID,
) -> None:
    """Ensure the user can approve or reject executions."""

    statement = select(OrganizationMembership.role).where(
        OrganizationMembership.organization_id == organization_id,
        OrganizationMembership.user_id == user_id,
        OrganizationMembership.is_active.is_(True),
    )

    role = db.scalar(statement)

    if role is None:
        raise ValueError("User is not an active organization member.")

    if role not in {"owner", "admin", "manager"}:
        raise PermissionError("User does not have permission to approve executions.")


def get_automation_execution(
    db: Session,
    organization_id: UUID,
    execution_id: UUID,
) -> AutomationExecution | None:
    """Retrieve an execution belonging to an organization."""

    statement = select(AutomationExecution).where(
        AutomationExecution.id == execution_id,
        AutomationExecution.organization_id == organization_id,
    )

    return db.scalar(statement)


def approve_automation_execution(
    db: Session,
    organization_id: UUID,
    execution_id: UUID,
    approver_id: UUID,
) -> AutomationExecution:
    """Approve an execution and record its audit log."""

    try:
        _validate_approver(db, organization_id, approver_id)

        statement = (
            select(AutomationExecution)
            .where(
                AutomationExecution.id == execution_id,
                AutomationExecution.organization_id == organization_id,
            )
            .with_for_update()
        )

        execution = db.scalar(statement)

        if execution is None:
            raise LookupError("Automation execution not found.")

        if execution.status != "awaiting_approval":
            raise ValueError("Execution is not awaiting approval.")

        if not execution.requires_approval:
            raise ValueError("Execution does not require approval.")

        if execution.requested_by == approver_id:
            raise PermissionError("Users cannot approve their own executions.")

        now = datetime.now(UTC)

        execution.approved_by = approver_id
        execution.approved_at = now
        execution.status = "pending"

        db.add(
            AutomationExecutionLog(
                organization_id=organization_id,
                execution_id=execution_id,
                step_name="approval",
                message="Automation execution approved.",
                log_level="info",
                details={"approved_by": str(approver_id)},
            )
        )

        db.commit()
        db.refresh(execution)

        return execution

    except Exception:
        db.rollback()
        raise


def reject_automation_execution(
    db: Session,
    organization_id: UUID,
    execution_id: UUID,
    rejector_id: UUID,
    reason: str,
) -> AutomationExecution:
    """Reject an execution and record its audit log."""

    try:
        _validate_approver(db, organization_id, rejector_id)

        if not reason or not reason.strip():
            raise ValueError("A rejection reason is required.")

        statement = (
            select(AutomationExecution)
            .where(
                AutomationExecution.id == execution_id,
                AutomationExecution.organization_id == organization_id,
            )
            .with_for_update()
        )

        execution = db.scalar(statement)

        if execution is None:
            raise LookupError("Automation execution not found.")

        if execution.status != "awaiting_approval":
            raise ValueError("Execution is not awaiting approval.")

        if not execution.requires_approval:
            raise ValueError("Execution does not require approval.")

        now = datetime.now(UTC)

        execution.status = "cancelled"
        execution.completed_at = now

        db.add(
            AutomationExecutionLog(
                organization_id=organization_id,
                execution_id=execution_id,
                step_name="rejection",
                message="Automation execution rejected.",
                log_level="warning",
                details={
                    "rejected_by": str(rejector_id),
                    "reason": reason.strip()[:1000],
                },
            )
        )

        db.commit()
        db.refresh(execution)

        return execution

    except Exception:
        db.rollback()
        raise


def list_automation_executions(
    db: Session,
    organization_id: UUID,
    skip: int = 0,
    limit: int = 20,
    workflow_id: UUID | None = None,
    status: str | None = None,
) -> tuple[list[AutomationExecution], int]:
    """Retrieve paginated execution history with optional filters."""

    filters = [
        AutomationExecution.organization_id == organization_id,
    ]

    if workflow_id:
        filters.append(AutomationExecution.workflow_id == workflow_id)

    if status:
        filters.append(AutomationExecution.status == status)

    count_statement = select(func.count()).select_from(AutomationExecution).where(*filters)

    total = db.scalar(count_statement) or 0

    items_statement = (
        select(AutomationExecution)
        .where(*filters)
        .order_by(AutomationExecution.created_at.desc())
        .offset(skip)
        .limit(limit)
    )

    items = list(db.scalars(items_statement).all())

    return items, total


def create_automation_execution(
    db: Session,
    organization_id: UUID,
    user_id: UUID,
    execution_data: AutomationExecutionCreate,
) -> AutomationExecution:
    """Create an execution using its trusted server-side action policy."""

    try:
        _validate_active_member(db, organization_id, user_id)

        workflow_statement = select(AutomationWorkflow).where(
            AutomationWorkflow.id == execution_data.workflow_id,
            AutomationWorkflow.organization_id == organization_id,
        )

        workflow = db.scalar(workflow_statement)

        if workflow is None:
            raise LookupError("Automation workflow not found.")

        if not workflow.is_active:
            raise ValueError("Cannot execute an inactive automation workflow.")

        if execution_data.trigger_event_id and workflow.trigger_type != "event":
            raise ValueError("Trigger event IDs are only allowed for event-triggered workflows.")

        action_config = validate_action_configuration(workflow.workflow_config)
        policy = get_automation_action_policy(action_config)

        requires_approval = policy["requires_approval"]

        execution = AutomationExecution(
            organization_id=organization_id,
            workflow_id=workflow.id,
            requested_by=user_id,
            trigger_event_id=execution_data.trigger_event_id,
            input_data=execution_data.input_data,
            action_snapshot=deepcopy(action_config),
            risk_level=policy["risk_level"],
            requires_approval=requires_approval,
            status="awaiting_approval" if requires_approval else "pending",
        )

        db.add(execution)
        db.commit()
        db.refresh(execution)

        return execution

    except IntegrityError as err:
        db.rollback()

        if execution_data.trigger_event_id is not None:
            duplicate_statement = select(AutomationExecution.id).where(
                AutomationExecution.organization_id == organization_id,
                AutomationExecution.workflow_id == execution_data.workflow_id,
                AutomationExecution.trigger_event_id == execution_data.trigger_event_id,
            )

            if db.scalar(duplicate_statement) is not None:
                raise ValueError("This workflow event has already been executed.") from err

        raise

    except Exception:
        db.rollback()
        raise


def update_automation_execution_status(
    db: Session,
    execution: AutomationExecution,
    organization_id: UUID,
    status: str,
    output_data: dict | None = None,
    error_message: str | None = None,
) -> AutomationExecution:
    """Update an execution's lifecycle status."""

    allowed_transitions = {
        "pending": {"running", "cancelled", "awaiting_approval"},
        "awaiting_approval": {"cancelled"},
        "running": {"completed", "failed", "cancelled"},
        "completed": set(),
        "failed": set(),
        "cancelled": set(),
    }

    if execution.organization_id != organization_id:
        raise ValueError("Execution does not belong to this organization.")

    if status not in allowed_transitions.get(execution.status, set()):
        raise ValueError(f"Cannot change execution status from {execution.status} to {status}.")

    if (
        status == "running"
        and execution.requires_approval
        and (execution.approved_by is None or execution.approved_at is None)
    ):
        raise ValueError("Execution requires approval before it can run.")

    if status == "failed" and (not error_message or not error_message.strip()):
        raise ValueError("An error message is required for failed executions.")

    if status == "completed" and error_message:
        raise ValueError("Completed executions cannot contain an error message.")

    now = datetime.now(UTC)

    if status == "running":
        execution.started_at = now

    if status in {"completed", "failed", "cancelled"}:
        execution.completed_at = now

    if status == "awaiting_approval":
        execution.requires_approval = True

    execution.status = status

    if output_data is not None:
        execution.output_data = output_data

    if error_message is not None:
        execution.error_message = error_message[:2000]

    try:
        db.commit()
        db.refresh(execution)
    except Exception:
        db.rollback()
        raise

    return execution


def create_automation_execution_log(
    db: Session,
    organization_id: UUID,
    execution_id: UUID,
    step_name: str,
    message: str,
    log_level: str = "info",
    details: dict | None = None,
) -> AutomationExecutionLog:
    """Record a log entry for an organization execution."""

    allowed_log_levels = {
        "debug",
        "info",
        "warning",
        "error",
        "critical",
    }

    if not step_name or not step_name.strip():
        raise ValueError("Step name cannot be empty.")

    if len(step_name) > 150:
        raise ValueError("Step name cannot exceed 150 characters.")

    if not message or not message.strip():
        raise ValueError("Log message cannot be empty.")

    if log_level not in allowed_log_levels:
        raise ValueError("Invalid log level.")

    if details is not None and not isinstance(details, dict):
        raise ValueError("Log details must be a dictionary.")

    execution = get_automation_execution(
        db,
        organization_id,
        execution_id,
    )

    if execution is None:
        raise LookupError("Automation execution not found.")

    log = AutomationExecutionLog(
        organization_id=organization_id,
        execution_id=execution_id,
        step_name=step_name.strip(),
        message=message.strip(),
        log_level=log_level,
        details=details or {},
    )

    try:
        db.add(log)
        db.commit()
        db.refresh(log)
    except Exception:
        db.rollback()
        raise

    return log


def list_automation_execution_logs(
    db: Session,
    organization_id: UUID,
    execution_id: UUID,
    skip: int = 0,
    limit: int = 20,
) -> tuple[list[AutomationExecutionLog], int]:
    """Retrieve paginated logs for an organization execution."""

    execution = get_automation_execution(
        db,
        organization_id,
        execution_id,
    )

    if execution is None:
        raise LookupError("Automation execution not found.")

    filters = [
        AutomationExecutionLog.organization_id == organization_id,
        AutomationExecutionLog.execution_id == execution_id,
    ]

    count_statement = select(func.count()).select_from(AutomationExecutionLog).where(*filters)

    total = db.scalar(count_statement) or 0

    items_statement = (
        select(AutomationExecutionLog)
        .where(*filters)
        .order_by(AutomationExecutionLog.created_at.desc())
        .offset(skip)
        .limit(limit)
    )

    items = list(db.scalars(items_statement).all())

    return items, total
