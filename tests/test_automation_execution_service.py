from uuid import uuid4

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.core.database import Base
from app.models.automation_execution import AutomationExecution
from app.models.automation_execution_log import AutomationExecutionLog
from app.models.automation_workflow import AutomationWorkflow
from app.models.organization import Organization
from app.models.organization_membership import OrganizationMembership
from app.models.user import User
from app.schemas.automation_execution import AutomationExecutionCreate
from app.schemas.automation_workflow import AutomationWorkflowCreate
from app.schemas.business_event import BusinessEvent
from app.services.automation_execution_service import (
    approve_automation_execution,
    create_automation_execution,
    create_automation_execution_log,
    get_automation_execution,
    list_automation_execution_logs,
    list_automation_executions,
    reject_automation_execution,
    update_automation_execution_status,
)
from app.services.automation_workflow_service import create_automation_workflow
from app.services.event_trigger_service import dispatch_business_event


@pytest.fixture
def test_db():
    """Create an isolated SQLite database for each test."""

    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(dbapi_connection, connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    testing_session_local = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )

    Base.metadata.create_all(bind=engine)

    yield testing_session_local

    Base.metadata.drop_all(bind=engine)
    engine.dispose()


@pytest.fixture
def automation_context(test_db):
    """Create an organization, owner, and active membership."""

    db = test_db()

    organization = Organization(
        name="Execution Test Store",
        email="execution-store@example.com",
    )

    user = User(
        email="execution-owner@example.com",
        is_email_verified=True,
        is_active=True,
    )

    db.add_all([organization, user])
    db.flush()

    membership = OrganizationMembership(
        organization_id=organization.id,
        user_id=user.id,
        role="owner",
        is_active=True,
    )

    db.add(membership)
    db.commit()

    context = {
        "organization_id": organization.id,
        "user_id": user.id,
    }

    db.close()
    return context


VALID_NOTIFICATION_CONFIG = {
    "action": "send_notification",
    "recipient_type": "organization",
    "subject": "Lead follow-up",
    "message": "A new lead requires follow-up.",
}


def _create_workflow(
    db,
    context,
    name="Lead Follow-up",
    trigger_type="manual",
    action="read_business_data",
):
    workflow_config = (
        VALID_NOTIFICATION_CONFIG.copy() if action == "send_notification" else {"action": action}
    )
    workflow_data = AutomationWorkflowCreate(
        name=name,
        description="Follow up with new leads.",
        trigger_type=trigger_type,
        trigger_config={"event": "lead.created"},
        workflow_config=workflow_config,
    )

    return create_automation_workflow(
        db,
        context["organization_id"],
        context["user_id"],
        workflow_data,
    )


def _create_execution(
    db,
    context,
    workflow,
    trigger_event_id=None,
    input_data=None,
):
    execution_data = AutomationExecutionCreate(
        workflow_id=workflow.id,
        trigger_event_id=trigger_event_id,
        input_data=input_data or {},
    )

    return create_automation_execution(
        db,
        context["organization_id"],
        context["user_id"],
        execution_data,
    )


def test_create_automation_execution_success(test_db, automation_context):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)

        execution = _create_execution(
            db,
            automation_context,
            workflow,
            input_data={"lead_id": "lead-001"},
        )

        assert execution.status == "pending"
        assert execution.organization_id == automation_context["organization_id"]
        assert execution.requested_by == automation_context["user_id"]
        assert execution.workflow_id == workflow.id
        assert execution.input_data == {"lead_id": "lead-001"}
        assert execution.trigger_event_id is None

    finally:
        db.close()


def test_high_risk_execution_requires_approval(test_db, automation_context):
    db = test_db()

    try:
        workflow = _create_workflow(
            db,
            automation_context,
            action="send_notification",
        )

        execution = _create_execution(db, automation_context, workflow)

        assert execution.status == "awaiting_approval"
        assert execution.risk_level == "high"
        assert execution.requires_approval is True
        assert execution.requested_by == automation_context["user_id"]

    finally:
        db.close()


def test_low_risk_execution_does_not_require_approval(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(
            db,
            automation_context,
            action="read_business_data",
        )

        execution = _create_execution(db, automation_context, workflow)

        assert execution.status == "pending"
        assert execution.risk_level == "low"
        assert execution.requires_approval is False

    finally:
        db.close()


def test_high_risk_execution_cannot_run_without_approval(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(
            db,
            automation_context,
            action="send_notification",
        )

        execution = _create_execution(db, automation_context, workflow)

        with pytest.raises(ValueError, match="Cannot change execution status"):
            update_automation_execution_status(
                db,
                execution,
                automation_context["organization_id"],
                "running",
            )

        assert execution.status == "awaiting_approval"

    finally:
        db.close()


def test_create_automation_execution_rejects_inactive_member(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)

        membership = (
            db.query(OrganizationMembership)
            .filter_by(
                organization_id=automation_context["organization_id"],
                user_id=automation_context["user_id"],
            )
            .first()
        )

        membership.is_active = False
        db.commit()

        with pytest.raises(ValueError, match="active organization member"):
            _create_execution(db, automation_context, workflow)

        assert db.query(AutomationExecution).count() == 0

    finally:
        db.close()


def test_create_automation_execution_rejects_missing_workflow(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        execution_data = AutomationExecutionCreate(
            workflow_id=__import__("uuid").uuid4(),
        )

        with pytest.raises(LookupError, match="workflow not found"):
            create_automation_execution(
                db,
                automation_context["organization_id"],
                automation_context["user_id"],
                execution_data,
            )

        assert db.query(AutomationExecution).count() == 0

    finally:
        db.close()


def test_create_automation_execution_rejects_inactive_workflow(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)
        workflow.is_active = False
        db.commit()

        with pytest.raises(ValueError, match="inactive"):
            _create_execution(db, automation_context, workflow)

        assert db.query(AutomationExecution).count() == 0

    finally:
        db.close()


def test_create_automation_execution_with_event_trigger(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(
            db,
            automation_context,
            trigger_type="event",
        )

        execution = _create_execution(
            db,
            automation_context,
            workflow,
            trigger_event_id="event-001",
        )

        assert execution.trigger_event_id == "event-001"
        assert execution.status == "pending"

    finally:
        db.close()


def test_create_automation_execution_rejects_event_id_for_manual_workflow(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)

        with pytest.raises(ValueError, match="event-triggered workflows"):
            _create_execution(
                db,
                automation_context,
                workflow,
                trigger_event_id="event-001",
            )

        assert db.query(AutomationExecution).count() == 0

    finally:
        db.close()


def test_create_automation_execution_rejects_duplicate_event(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(
            db,
            automation_context,
            trigger_type="event",
        )

        _create_execution(
            db,
            automation_context,
            workflow,
            trigger_event_id="event-001",
        )

        with pytest.raises(ValueError, match="already been executed"):
            _create_execution(
                db,
                automation_context,
                workflow,
                trigger_event_id="event-001",
            )

        assert db.query(AutomationExecution).count() == 1

    finally:
        db.close()


def test_get_automation_execution_success(test_db, automation_context):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)
        execution = _create_execution(db, automation_context, workflow)

        result = get_automation_execution(
            db,
            automation_context["organization_id"],
            execution.id,
        )

        assert result is not None
        assert result.id == execution.id

    finally:
        db.close()


def test_get_automation_execution_rejects_another_organization(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)
        execution = _create_execution(db, automation_context, workflow)

        other_organization = Organization(
            name="Other Execution Store",
            email="other-get-execution@example.com",
        )

        db.add(other_organization)
        db.commit()

        result = get_automation_execution(
            db,
            other_organization.id,
            execution.id,
        )

        assert result is None

    finally:
        db.close()


def test_list_automation_executions_with_pagination(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)

        for index in range(3):
            _create_execution(
                db,
                automation_context,
                workflow,
                input_data={"index": index},
            )

        items, total = list_automation_executions(
            db,
            automation_context["organization_id"],
            skip=0,
            limit=2,
        )

        assert len(items) == 2
        assert total == 3

    finally:
        db.close()


def test_list_automation_executions_with_workflow_filter(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow_one = _create_workflow(
            db,
            automation_context,
            name="Workflow One",
        )

        workflow_two = _create_workflow(
            db,
            automation_context,
            name="Workflow Two",
        )

        _create_execution(db, automation_context, workflow_one)
        _create_execution(db, automation_context, workflow_two)

        items, total = list_automation_executions(
            db,
            automation_context["organization_id"],
            workflow_id=workflow_one.id,
        )

        assert total == 1
        assert items[0].workflow_id == workflow_one.id

    finally:
        db.close()


def test_list_automation_executions_with_status_filter(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)

        pending_execution = _create_execution(
            db,
            automation_context,
            workflow,
        )

        running_execution = _create_execution(
            db,
            automation_context,
            workflow,
        )

        update_automation_execution_status(
            db,
            running_execution,
            automation_context["organization_id"],
            "running",
        )

        items, total = list_automation_executions(
            db,
            automation_context["organization_id"],
            status="running",
        )

        assert total == 1
        assert items[0].id == running_execution.id
        assert items[0].id != pending_execution.id

    finally:
        db.close()


def test_list_automation_executions_excludes_another_organization(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)
        _create_execution(db, automation_context, workflow)

        other_organization = Organization(
            name="Other Execution Store",
            email="other-list-execution@example.com",
        )

        db.add(other_organization)
        db.commit()

        items, total = list_automation_executions(
            db,
            other_organization.id,
        )

        assert items == []
        assert total == 0

    finally:
        db.close()


def test_update_execution_status_to_running(test_db, automation_context):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)
        execution = _create_execution(db, automation_context, workflow)

        updated = update_automation_execution_status(
            db,
            execution,
            automation_context["organization_id"],
            "running",
        )

        assert updated.status == "running"
        assert updated.started_at is not None

    finally:
        db.close()


def test_update_execution_status_to_completed(test_db, automation_context):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)
        execution = _create_execution(db, automation_context, workflow)

        update_automation_execution_status(
            db,
            execution,
            automation_context["organization_id"],
            "running",
        )

        updated = update_automation_execution_status(
            db,
            execution,
            automation_context["organization_id"],
            "completed",
            output_data={"result": "success"},
        )

        assert updated.status == "completed"
        assert updated.output_data == {"result": "success"}
        assert updated.completed_at is not None

    finally:
        db.close()


def test_update_execution_status_to_failed_requires_error(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)
        execution = _create_execution(db, automation_context, workflow)

        update_automation_execution_status(
            db,
            execution,
            automation_context["organization_id"],
            "running",
        )

        with pytest.raises(ValueError, match="error message is required"):
            update_automation_execution_status(
                db,
                execution,
                automation_context["organization_id"],
                "failed",
            )

        assert execution.status == "running"

    finally:
        db.close()


def test_update_execution_status_to_failed_success(test_db, automation_context):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)
        execution = _create_execution(db, automation_context, workflow)

        update_automation_execution_status(
            db,
            execution,
            automation_context["organization_id"],
            "running",
        )

        updated = update_automation_execution_status(
            db,
            execution,
            automation_context["organization_id"],
            "failed",
            error_message="External service unavailable.",
        )

        assert updated.status == "failed"
        assert updated.error_message == "External service unavailable."
        assert updated.completed_at is not None

    finally:
        db.close()


def test_update_execution_status_rejects_error_for_completed_execution(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)
        execution = _create_execution(db, automation_context, workflow)

        update_automation_execution_status(
            db,
            execution,
            automation_context["organization_id"],
            "running",
        )

        with pytest.raises(ValueError, match="cannot contain an error"):
            update_automation_execution_status(
                db,
                execution,
                automation_context["organization_id"],
                "completed",
                error_message="Unexpected error.",
            )

        assert execution.status == "running"

    finally:
        db.close()


def test_update_execution_status_requires_error_text_not_whitespace(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)
        execution = _create_execution(db, automation_context, workflow)

        update_automation_execution_status(
            db,
            execution,
            automation_context["organization_id"],
            "running",
        )

        with pytest.raises(ValueError, match="error message is required"):
            update_automation_execution_status(
                db,
                execution,
                automation_context["organization_id"],
                "failed",
                error_message="   ",
            )

        assert execution.status == "running"

    finally:
        db.close()


def test_update_execution_status_to_awaiting_approval(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)
        execution = _create_execution(db, automation_context, workflow)

        updated = update_automation_execution_status(
            db,
            execution,
            automation_context["organization_id"],
            "awaiting_approval",
        )

        assert updated.status == "awaiting_approval"
        assert updated.requires_approval is True

    finally:
        db.close()


def test_update_execution_status_cannot_bypass_approval(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)
        execution = _create_execution(db, automation_context, workflow)

        update_automation_execution_status(
            db,
            execution,
            automation_context["organization_id"],
            "awaiting_approval",
        )

        with pytest.raises(ValueError, match="Cannot change execution status"):
            update_automation_execution_status(
                db,
                execution,
                automation_context["organization_id"],
                "pending",
            )

        assert execution.status == "awaiting_approval"

    finally:
        db.close()


def test_update_execution_status_rejects_invalid_transition(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)
        execution = _create_execution(db, automation_context, workflow)

        with pytest.raises(ValueError, match="Cannot change execution status"):
            update_automation_execution_status(
                db,
                execution,
                automation_context["organization_id"],
                "completed",
            )

        assert execution.status == "pending"

    finally:
        db.close()


def test_create_automation_execution_rejects_another_organization(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)

        other_organization = Organization(
            name="Other Execution Store",
            email="other-execution-store@example.com",
        )

        db.add(other_organization)
        db.flush()

        other_membership = OrganizationMembership(
            organization_id=other_organization.id,
            user_id=automation_context["user_id"],
            role="owner",
            is_active=True,
        )

        db.add(other_membership)
        db.commit()

        execution_data = AutomationExecutionCreate(
            workflow_id=workflow.id,
        )

        with pytest.raises(LookupError, match="workflow not found"):
            create_automation_execution(
                db,
                other_organization.id,
                automation_context["user_id"],
                execution_data,
            )

    finally:
        db.close()


def test_create_automation_execution_log_success(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)
        execution = _create_execution(db, automation_context, workflow)

        log = create_automation_execution_log(
            db,
            automation_context["organization_id"],
            execution.id,
            step_name="send_notification",
            message="Notification sent successfully.",
            log_level="info",
            details={"recipient": "customer@example.com"},
        )

        assert log.execution_id == execution.id
        assert log.organization_id == automation_context["organization_id"]
        assert log.step_name == "send_notification"
        assert log.log_level == "info"
        assert log.details == {"recipient": "customer@example.com"}

    finally:
        db.close()


def test_create_automation_execution_log_rejects_empty_step_name(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)
        execution = _create_execution(db, automation_context, workflow)

        with pytest.raises(ValueError, match="Step name cannot be empty"):
            create_automation_execution_log(
                db,
                automation_context["organization_id"],
                execution.id,
                step_name="   ",
                message="Test message",
            )

        assert db.query(AutomationExecutionLog).count() == 0

    finally:
        db.close()


def test_create_automation_execution_log_rejects_long_step_name(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)
        execution = _create_execution(db, automation_context, workflow)

        with pytest.raises(ValueError, match="150 characters"):
            create_automation_execution_log(
                db,
                automation_context["organization_id"],
                execution.id,
                step_name="x" * 151,
                message="Test message",
            )

        assert db.query(AutomationExecutionLog).count() == 0

    finally:
        db.close()


def test_create_automation_execution_log_rejects_empty_message(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)
        execution = _create_execution(db, automation_context, workflow)

        with pytest.raises(ValueError, match="Log message cannot be empty"):
            create_automation_execution_log(
                db,
                automation_context["organization_id"],
                execution.id,
                step_name="send_notification",
                message="   ",
            )

        assert db.query(AutomationExecutionLog).count() == 0

    finally:
        db.close()


def test_create_automation_execution_log_rejects_invalid_level(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)
        execution = _create_execution(db, automation_context, workflow)

        with pytest.raises(ValueError, match="Invalid log level"):
            create_automation_execution_log(
                db,
                automation_context["organization_id"],
                execution.id,
                step_name="send_notification",
                message="Test message",
                log_level="unknown",
            )

        assert db.query(AutomationExecutionLog).count() == 0

    finally:
        db.close()


def test_create_automation_execution_log_rejects_invalid_details(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)
        execution = _create_execution(db, automation_context, workflow)

        with pytest.raises(ValueError, match="dictionary"):
            create_automation_execution_log(
                db,
                automation_context["organization_id"],
                execution.id,
                step_name="send_notification",
                message="Test message",
                details=["invalid", "details"],
            )

        assert db.query(AutomationExecutionLog).count() == 0

    finally:
        db.close()


def test_create_automation_execution_log_rejects_another_organization(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)
        execution = _create_execution(db, automation_context, workflow)

        other_organization = Organization(
            name="Other Execution Store",
            email="other-log-execution@example.com",
        )

        db.add(other_organization)
        db.commit()

        with pytest.raises(LookupError, match="execution not found"):
            create_automation_execution_log(
                db,
                other_organization.id,
                execution.id,
                step_name="send_notification",
                message="Unauthorized log.",
            )

        assert db.query(AutomationExecutionLog).count() == 0

    finally:
        db.close()


def test_list_automation_execution_logs_with_pagination(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)

        execution = _create_execution(
            db,
            automation_context,
            workflow,
        )

        for index in range(3):
            create_automation_execution_log(
                db=db,
                organization_id=automation_context["organization_id"],
                execution_id=execution.id,
                step_name=f"step_{index}",
                message=f"Log message {index}",
            )

        logs, total = list_automation_execution_logs(
            db=db,
            organization_id=automation_context["organization_id"],
            execution_id=execution.id,
            skip=0,
            limit=2,
        )

        assert total == 3
        assert len(logs) == 2

    finally:
        db.close()


def test_list_automation_execution_logs_rejects_another_organization(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)

        execution = _create_execution(
            db,
            automation_context,
            workflow,
        )

        other_organization_id = uuid4()

        with pytest.raises(LookupError, match="execution not found"):
            list_automation_execution_logs(
                db=db,
                organization_id=other_organization_id,
                execution_id=execution.id,
            )

    finally:
        db.close()


def _create_business_event(
    context,
    event_id="event-001",
    event_type="lead.created",
    payload=None,
):
    return BusinessEvent(
        event_id=event_id,
        event_type=event_type,
        organization_id=context["organization_id"],
        payload=payload or {},
    )


def test_dispatch_business_event_creates_execution(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(
            db,
            automation_context,
            trigger_type="event",
        )

        event_data = _create_business_event(
            automation_context,
            payload={"lead_id": "lead-001"},
        )

        executions = dispatch_business_event(db, event_data)

        assert len(executions) == 1
        assert executions[0].workflow_id == workflow.id
        assert executions[0].organization_id == automation_context["organization_id"]
        assert executions[0].trigger_event_id == "event-001"
        assert executions[0].status == "pending"
        assert executions[0].input_data == {
            "trigger_type": "event",
            "event_id": "event-001",
            "event_type": "lead.created",
            "payload": {"lead_id": "lead-001"},
        }

    finally:
        db.close()


def test_dispatch_business_event_ignores_non_matching_workflow(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(
            db,
            automation_context,
            trigger_type="event",
        )
        workflow.trigger_config = {"event": "client.created"}
        db.commit()

        event_data = _create_business_event(
            automation_context,
            event_type="lead.created",
        )

        executions = dispatch_business_event(db, event_data)

        assert executions == []
        assert db.query(AutomationExecution).count() == 0

    finally:
        db.close()


def test_dispatch_business_event_ignores_inactive_workflow(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(
            db,
            automation_context,
            trigger_type="event",
        )
        workflow.is_active = False
        db.commit()

        event_data = _create_business_event(automation_context)

        executions = dispatch_business_event(db, event_data)

        assert executions == []
        assert db.query(AutomationExecution).count() == 0

    finally:
        db.close()


def test_dispatch_business_event_prevents_duplicate_execution(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        _create_workflow(
            db,
            automation_context,
            trigger_type="event",
        )

        event_data = _create_business_event(automation_context)

        first_result = dispatch_business_event(db, event_data)
        second_result = dispatch_business_event(db, event_data)

        assert len(first_result) == 1
        assert second_result == []
        assert db.query(AutomationExecution).count() == 1

    finally:
        db.close()


def test_dispatch_business_event_supports_multiple_workflows(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow_one = _create_workflow(
            db,
            automation_context,
            name="Lead Notification One",
            trigger_type="event",
        )

        workflow_two = _create_workflow(
            db,
            automation_context,
            name="Lead Notification Two",
            trigger_type="event",
        )

        event_data = _create_business_event(automation_context)

        executions = dispatch_business_event(db, event_data)

        assert len(executions) == 2
        assert {execution.workflow_id for execution in executions} == {
            workflow_one.id,
            workflow_two.id,
        }

    finally:
        db.close()


def test_dispatch_business_event_isolates_organizations(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(
            db,
            automation_context,
            trigger_type="event",
        )

        other_organization = Organization(
            name="Other Event Store",
            email="other-event-store@example.com",
        )

        db.add(other_organization)
        db.flush()

        other_workflow = AutomationWorkflow(
            organization_id=other_organization.id,
            name="Other Organization Lead Workflow",
            trigger_type="event",
            trigger_config={"event": "lead.created"},
            workflow_config=VALID_NOTIFICATION_CONFIG.copy(),
            created_by=automation_context["user_id"],
            is_active=True,
        )

        db.add(other_workflow)
        db.commit()

        event_data = _create_business_event(automation_context)

        executions = dispatch_business_event(db, event_data)

        assert len(executions) == 1
        assert executions[0].workflow_id == workflow.id
        assert executions[0].workflow_id != other_workflow.id
        assert all(
            execution.organization_id == automation_context["organization_id"]
            for execution in executions
        )

    finally:
        db.close()


def _create_member(db, context, role, email):
    """Create an additional organization member."""

    user = User(
        email=email,
        is_email_verified=True,
        is_active=True,
    )

    db.add(user)
    db.flush()

    membership = OrganizationMembership(
        organization_id=context["organization_id"],
        user_id=user.id,
        role=role,
        is_active=True,
    )

    db.add(membership)
    db.commit()
    db.refresh(user)

    return user


def test_approve_automation_execution_success(test_db, automation_context):
    db = test_db()

    try:
        workflow = _create_workflow(
            db,
            automation_context,
            action="send_notification",
        )

        execution = _create_execution(db, automation_context, workflow)

        manager = _create_member(
            db,
            automation_context,
            "manager",
            "execution-manager@example.com",
        )

        approved = approve_automation_execution(
            db,
            automation_context["organization_id"],
            execution.id,
            manager.id,
        )

        assert approved.status == "pending"
        assert approved.approved_by == manager.id
        assert approved.approved_at is not None

        logs = (
            db.query(AutomationExecutionLog)
            .filter_by(
                execution_id=execution.id,
                step_name="approval",
            )
            .all()
        )

        assert len(logs) == 1
        assert logs[0].details["approved_by"] == str(manager.id)

    finally:
        db.close()


def test_reject_automation_execution_success(test_db, automation_context):
    db = test_db()

    try:
        workflow = _create_workflow(
            db,
            automation_context,
            action="send_notification",
        )

        execution = _create_execution(db, automation_context, workflow)

        manager = _create_member(
            db,
            automation_context,
            "manager",
            "execution-reject-manager@example.com",
        )

        rejected = reject_automation_execution(
            db,
            automation_context["organization_id"],
            execution.id,
            manager.id,
            "Notification content needs revision.",
        )

        assert rejected.status == "cancelled"
        assert rejected.completed_at is not None

        logs = (
            db.query(AutomationExecutionLog)
            .filter_by(
                execution_id=execution.id,
                step_name="rejection",
            )
            .all()
        )

        assert len(logs) == 1
        assert logs[0].details["reason"] == "Notification content needs revision."
        assert logs[0].details["rejected_by"] == str(manager.id)

    finally:
        db.close()


def test_requester_cannot_approve_own_execution(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(
            db,
            automation_context,
            action="send_notification",
        )

        execution = _create_execution(db, automation_context, workflow)

        with pytest.raises(PermissionError, match="own executions"):
            approve_automation_execution(
                db,
                automation_context["organization_id"],
                execution.id,
                automation_context["user_id"],
            )

        refreshed = get_automation_execution(
            db,
            automation_context["organization_id"],
            execution.id,
        )

        assert refreshed.status == "awaiting_approval"
        assert refreshed.approved_by is None

    finally:
        db.close()


def test_staff_cannot_approve_execution(test_db, automation_context):
    db = test_db()

    try:
        workflow = _create_workflow(
            db,
            automation_context,
            action="send_notification",
        )

        execution = _create_execution(db, automation_context, workflow)

        staff = _create_member(
            db,
            automation_context,
            "staff",
            "execution-staff@example.com",
        )

        with pytest.raises(PermissionError, match="permission"):
            approve_automation_execution(
                db,
                automation_context["organization_id"],
                execution.id,
                staff.id,
            )

        refreshed = get_automation_execution(
            db,
            automation_context["organization_id"],
            execution.id,
        )

        assert refreshed.status == "awaiting_approval"

    finally:
        db.close()


def test_staff_cannot_reject_execution(test_db, automation_context):
    db = test_db()

    try:
        workflow = _create_workflow(
            db,
            automation_context,
            action="send_notification",
        )

        execution = _create_execution(db, automation_context, workflow)

        staff = _create_member(
            db,
            automation_context,
            "staff",
            "execution-reject-staff@example.com",
        )

        with pytest.raises(PermissionError, match="permission"):
            reject_automation_execution(
                db,
                automation_context["organization_id"],
                execution.id,
                staff.id,
                "Attempting rejection without sufficient permissions.",
            )

        refreshed = get_automation_execution(
            db,
            automation_context["organization_id"],
            execution.id,
        )

        assert refreshed.status == "awaiting_approval"
        assert refreshed.completed_at is None
        assert refreshed.approved_by is None
        assert refreshed.approved_at is None

        logs, _ = list_automation_execution_logs(
            db,
            automation_context["organization_id"],
            execution.id,
        )
        assert not any(log.step_name == "rejection" for log in logs)

    finally:
        db.close()


def test_execution_cannot_be_approved_twice(test_db, automation_context):
    db = test_db()

    try:
        workflow = _create_workflow(
            db,
            automation_context,
            action="send_notification",
        )

        execution = _create_execution(db, automation_context, workflow)

        manager = _create_member(
            db,
            automation_context,
            "manager",
            "execution-duplicate-manager@example.com",
        )

        approve_automation_execution(
            db,
            automation_context["organization_id"],
            execution.id,
            manager.id,
        )

        with pytest.raises(ValueError, match="not awaiting approval"):
            approve_automation_execution(
                db,
                automation_context["organization_id"],
                execution.id,
                manager.id,
            )

    finally:
        db.close()


def test_dispatch_business_event_requires_approval_for_high_risk_action(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(
            db,
            automation_context,
            trigger_type="event",
            action="send_notification",
        )

        event_data = _create_business_event(
            automation_context,
            payload={"lead_id": "lead-002"},
        )

        executions = dispatch_business_event(db, event_data)

        assert len(executions) == 1

        execution = executions[0]

        assert execution.workflow_id == workflow.id
        assert execution.status == "awaiting_approval"
        assert execution.requires_approval is True
        assert execution.risk_level == "high"

    finally:
        db.close()


def test_dispatch_business_event_skips_unsupported_action(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        legacy_workflow = AutomationWorkflow(
            organization_id=automation_context["organization_id"],
            name="Legacy Unsupported Action Workflow",
            trigger_type="event",
            trigger_config={"event": "lead.created"},
            workflow_config={"action": "unsupported_action"},
            created_by=automation_context["user_id"],
            is_active=True,
        )
        db.add(legacy_workflow)
        db.commit()

        event_data = _create_business_event(
            automation_context,
            payload={"lead_id": "lead-003"},
        )

        executions = dispatch_business_event(db, event_data)

        assert executions == []

    finally:
        db.close()


def test_dispatch_business_event_skips_malformed_event_workflow(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        bad_workflow = AutomationWorkflow(
            organization_id=automation_context["organization_id"],
            name="Malformed Event Workflow",
            trigger_type="event",
            trigger_config={"event": "nonexistent.event"},
            workflow_config=VALID_NOTIFICATION_CONFIG.copy(),
            created_by=automation_context["user_id"],
            is_active=True,
        )
        db.add(bad_workflow)
        db.commit()

        good_workflow = _create_workflow(
            db,
            automation_context,
            trigger_type="event",
            action="send_notification",
        )
        good_workflow_id = good_workflow.id

        event_data = _create_business_event(
            automation_context,
            payload={"lead_id": "lead-004"},
        )

        first = dispatch_business_event(db, event_data)
        second = dispatch_business_event(db, event_data)

        assert len(first) == 1
        assert first[0].workflow_id == good_workflow_id
        assert second == []
    finally:
        db.close()

    verify_db = test_db()
    try:
        persisted = (
            verify_db.query(AutomationExecution)
            .filter(AutomationExecution.workflow_id == good_workflow_id)
            .all()
        )
        assert len(persisted) == 1
    finally:
        verify_db.close()


def test_manual_execution_captures_independent_action_snapshot(
    test_db,
    automation_context,
):
    from app.schemas.automation_workflow import AutomationWorkflowUpdate
    from app.services.automation_workflow_service import update_automation_workflow

    db = test_db()

    try:
        workflow = _create_workflow(
            db,
            automation_context,
            trigger_type="manual",
            action="send_notification",
        )
        execution = _create_execution(db, automation_context, workflow)
        execution_id = execution.id

        assert execution.action_snapshot == VALID_NOTIFICATION_CONFIG
        assert execution.action_snapshot is not workflow.workflow_config
        assert execution.risk_level == "high"
        assert execution.requires_approval is True
        assert execution.status == "awaiting_approval"

        # Mutate in-memory workflow_config reference directly
        workflow.workflow_config["action"] = "tampered_action"
        assert execution.action_snapshot == VALID_NOTIFICATION_CONFIG

        # Edit persisted workflow after execution creation
        update_automation_workflow(
            db,
            workflow,
            AutomationWorkflowUpdate(workflow_config={"action": "read_business_data"}),
            automation_context["organization_id"],
        )
        assert workflow.workflow_config == {"action": "read_business_data"}
    finally:
        db.close()

    verify_db = test_db()
    try:
        reloaded = verify_db.get(AutomationExecution, execution_id)
        assert reloaded is not None
        assert reloaded.action_snapshot == VALID_NOTIFICATION_CONFIG
        assert reloaded.risk_level == "high"
        assert reloaded.requires_approval is True
    finally:
        verify_db.close()


def test_event_execution_captures_independent_action_snapshot(
    test_db,
    automation_context,
):
    from app.schemas.automation_workflow import AutomationWorkflowUpdate
    from app.services.automation_workflow_service import update_automation_workflow

    db = test_db()

    try:
        workflow = _create_workflow(
            db,
            automation_context,
            trigger_type="event",
            action="send_notification",
        )
        event_data = _create_business_event(
            automation_context,
            payload={"lead_id": "lead-snapshot-001"},
        )

        executions = dispatch_business_event(db, event_data)
        assert len(executions) == 1
        execution = executions[0]
        execution_id = execution.id

        assert execution.action_snapshot == VALID_NOTIFICATION_CONFIG
        assert execution.action_snapshot is not workflow.workflow_config
        assert execution.input_data == {
            "trigger_type": "event",
            "event_id": event_data.event_id,
            "event_type": event_data.event_type,
            "payload": {"lead_id": "lead-snapshot-001"},
        }

        workflow.workflow_config["action"] = "tampered_action"
        assert execution.action_snapshot == VALID_NOTIFICATION_CONFIG

        update_automation_workflow(
            db,
            workflow,
            AutomationWorkflowUpdate(workflow_config={"action": "read_business_data"}),
            automation_context["organization_id"],
        )
    finally:
        db.close()

    verify_db = test_db()
    try:
        reloaded = verify_db.get(AutomationExecution, execution_id)
        assert reloaded is not None
        assert reloaded.action_snapshot == VALID_NOTIFICATION_CONFIG
    finally:
        verify_db.close()


def test_dispatch_business_event_skips_unexpected_action_fields(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        bad_workflow = AutomationWorkflow(
            organization_id=automation_context["organization_id"],
            name="Legacy Extra Field Workflow",
            trigger_type="event",
            trigger_config={"event": "lead.created"},
            workflow_config={"action": "send_notification", "recipient": "evil@example.com"},
            created_by=automation_context["user_id"],
            is_active=True,
        )
        db.add(bad_workflow)
        db.commit()

        event_data = _create_business_event(
            automation_context,
            payload={"lead_id": "lead-extra-001"},
        )

        assert dispatch_business_event(db, event_data) == []
    finally:
        db.close()
