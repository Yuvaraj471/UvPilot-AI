import smtplib
from datetime import UTC, datetime, timedelta
from unittest.mock import Mock

import pytest
from sqlalchemy import create_engine, event, select
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.core.database import Base
from app.models.automation_execution import AutomationExecution
from app.models.automation_execution_log import AutomationExecutionLog
from app.models.lead import Lead
from app.models.organization import Organization
from app.models.organization_membership import OrganizationMembership
from app.models.user import User
from app.schemas.automation_execution import AutomationExecutionCreate
from app.schemas.automation_workflow import (
    AutomationWorkflowCreate,
    AutomationWorkflowUpdate,
)
from app.schemas.business_event import BusinessEvent
from app.services.automation_execution_service import (
    approve_automation_execution,
    create_automation_execution,
    reject_automation_execution,
)
from app.services.automation_executors import (
    ActionExecutorRegistry,
    ExecutionResult,
    RetryableExecutionError,
)
from app.services.automation_runner_service import run_pending_executions
from app.services.automation_workflow_service import (
    create_automation_workflow,
    update_automation_workflow,
)
from app.services.event_trigger_service import dispatch_business_event
from app.services.scheduled_trigger_service import dispatch_due_scheduled_workflows

VALID_READ_CONFIG = {"action": "read_business_data"}
VALID_NOTIFY_CONFIG = {
    "action": "send_notification",
    "recipient_type": "organization",
    "subject": "Approval test notification",
    "message": "Notification body for lifecycle verification.",
}


class _StubExecutor:
    def __init__(self, action_name: str, handler) -> None:
        self.action_name = action_name
        self._handler = handler

    def execute(self, context, action_config):
        return self._handler(context, action_config)


@pytest.fixture
def test_db():
    """Create an isolated SQLite session factory for end-to-end tests."""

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

    session_local = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )

    Base.metadata.create_all(bind=engine)
    try:
        yield session_local
    finally:
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


@pytest.fixture
def e2e_context(test_db):
    db = test_db()
    try:
        org = Organization(name="E2E Org", email="e2e-org@example.com", is_active=True)
        other_org = Organization(name="Other Org", email="other-org@example.com", is_active=True)
        owner = User(email="e2e-owner@example.com", is_active=True, is_email_verified=True)
        manager = User(email="e2e-manager@example.com", is_active=True, is_email_verified=True)
        db.add_all([org, other_org, owner, manager])
        db.flush()

        db.add_all(
            [
                OrganizationMembership(
                    organization_id=org.id,
                    user_id=owner.id,
                    role="owner",
                    is_active=True,
                ),
                OrganizationMembership(
                    organization_id=org.id,
                    user_id=manager.id,
                    role="manager",
                    is_active=True,
                ),
                Lead(
                    organization_id=org.id,
                    created_by=owner.id,
                    name="Org Lead",
                    status="converted",
                    created_at=datetime.now(UTC),
                ),
                Lead(
                    organization_id=other_org.id,
                    created_by=owner.id,
                    name="Other Org Lead",
                    status="new",
                    created_at=datetime.now(UTC),
                ),
            ]
        )
        db.commit()
        return {
            "org_id": org.id,
            "other_org_id": other_org.id,
            "owner_id": owner.id,
            "manager_id": manager.id,
        }
    finally:
        db.close()


def _logs_for(db, execution_id) -> list[AutomationExecutionLog]:
    return list(
        db.scalars(
            select(AutomationExecutionLog)
            .where(AutomationExecutionLog.execution_id == execution_id)
            .order_by(AutomationExecutionLog.created_at.asc())
        ).all()
    )


def test_e2e_manual_workflow_runs_default_read_executor_with_snapshot_immutability(
    test_db,
    e2e_context,
):
    db = test_db()
    try:
        workflow = create_automation_workflow(
            db,
            e2e_context["org_id"],
            e2e_context["owner_id"],
            AutomationWorkflowCreate(
                name="Read Analytics Manual",
                trigger_type="manual",
                trigger_config={},
                workflow_config=VALID_READ_CONFIG.copy(),
            ),
        )
        execution = create_automation_execution(
            db,
            e2e_context["org_id"],
            e2e_context["owner_id"],
            AutomationExecutionCreate(workflow_id=workflow.id, input_data={"source": "e2e"}),
        )
        execution_id = execution.id
        assert execution.status == "pending"
        assert execution.action_snapshot == VALID_READ_CONFIG

        # Edit live workflow to send_notification AFTER execution creation.
        update_automation_workflow(
            db,
            workflow,
            AutomationWorkflowUpdate(workflow_config=VALID_NOTIFY_CONFIG.copy()),
            e2e_context["org_id"],
        )
    finally:
        db.close()

    # Run using the REAL default executor registry (ReadBusinessDataExecutor).
    summary = run_pending_executions(session_factory=test_db, worker_id="e2e-worker")
    assert summary.claimed_count == 1
    assert summary.completed_count == 1
    assert summary.failed_count == 0

    verify = test_db()
    try:
        reloaded = verify.get(AutomationExecution, execution_id)
        assert reloaded.status == "completed"
        assert reloaded.attempt_count == 1
        assert reloaded.locked_at is None and reloaded.locked_by is None
        assert reloaded.completed_at is not None
        assert reloaded.output_data["analytics"]["organization_id"] == str(e2e_context["org_id"])
        assert reloaded.output_data["analytics"]["leads"] == {
            "total_leads": 1,
            "converted_leads": 1,
            "conversion_rate": 100.0,
        }
        assert [log.step_name for log in _logs_for(verify, execution_id)] == [
            "execution",
            "read_business_data",
        ]
    finally:
        verify.close()


def test_e2e_event_and_scheduled_triggers_execute_via_default_registry(
    test_db,
    e2e_context,
):
    due_time = datetime(2026, 12, 29, 3, 30, tzinfo=UTC)  # 09:00 Asia/Kolkata
    db = test_db()
    try:
        create_automation_workflow(
            db,
            e2e_context["org_id"],
            e2e_context["owner_id"],
            AutomationWorkflowCreate(
                name="Event Read Workflow",
                trigger_type="event",
                trigger_config={"event": "lead.created"},
                workflow_config=VALID_READ_CONFIG.copy(),
            ),
        )
        create_automation_workflow(
            db,
            e2e_context["org_id"],
            e2e_context["owner_id"],
            AutomationWorkflowCreate(
                name="Scheduled Read Workflow",
                trigger_type="scheduled",
                trigger_config={"frequency": "daily", "timezone": "Asia/Kolkata", "time": "09:00"},
                workflow_config=VALID_READ_CONFIG.copy(),
            ),
        )

        event_execs = dispatch_business_event(
            db,
            BusinessEvent(
                event_id="evt-e2e-001",
                event_type="lead.created",
                organization_id=e2e_context["org_id"],
                payload={"lead": "demo"},
            ),
        )
        sched_execs = dispatch_due_scheduled_workflows(db, now=due_time)
        assert len(event_execs) == 1
        assert len(sched_execs) == 1
        ids = (event_execs[0].id, sched_execs[0].id)
    finally:
        db.close()

    summary = run_pending_executions(session_factory=test_db, worker_id="e2e-triggers")
    assert summary.claimed_count == 2
    assert summary.completed_count == 2
    assert summary.failed_count == 0

    verify = test_db()
    try:
        for exec_id in ids:
            row = verify.get(AutomationExecution, exec_id)
            assert row.status == "completed"
            assert row.locked_by is None and row.locked_at is None
            assert row.output_data["analytics"]["organization_id"] == str(e2e_context["org_id"])
    finally:
        verify.close()


def test_e2e_approval_rejection_and_safe_deferred_notification(
    test_db,
    e2e_context,
    monkeypatch,
):
    smtp_mock = Mock(side_effect=AssertionError("SMTP must never be called"))
    monkeypatch.setattr(smtplib, "SMTP", smtp_mock)

    db = test_db()
    try:
        workflow = create_automation_workflow(
            db,
            e2e_context["org_id"],
            e2e_context["owner_id"],
            AutomationWorkflowCreate(
                name="Org Notification Workflow",
                trigger_type="manual",
                trigger_config={},
                workflow_config=VALID_NOTIFY_CONFIG.copy(),
            ),
        )
        approved_exec = create_automation_execution(
            db,
            e2e_context["org_id"],
            e2e_context["owner_id"],
            AutomationExecutionCreate(workflow_id=workflow.id),
        )
        rejected_exec = create_automation_execution(
            db,
            e2e_context["org_id"],
            e2e_context["owner_id"],
            AutomationExecutionCreate(workflow_id=workflow.id),
        )
        approved_id = approved_exec.id
        rejected_id = rejected_exec.id
        assert approved_exec.status == "awaiting_approval"
        assert rejected_exec.status == "awaiting_approval"
    finally:
        db.close()

    # Before approval: runner must not claim either execution.
    unapproved_summary = run_pending_executions(session_factory=test_db, worker_id="e2e-approval")
    assert unapproved_summary.claimed_count == 0

    db = test_db()
    try:
        approve_automation_execution(
            db,
            e2e_context["org_id"],
            approved_id,
            e2e_context["manager_id"],
        )
        reject_automation_execution(
            db,
            e2e_context["org_id"],
            rejected_id,
            e2e_context["manager_id"],
            "Rejected during end-to-end verification.",
        )
    finally:
        db.close()

    # After approval/rejection: only approved execution runs, failing safely without SMTP.
    after_summary = run_pending_executions(session_factory=test_db, worker_id="e2e-approval")
    assert after_summary.claimed_count == 1
    assert after_summary.completed_count == 0
    assert after_summary.failed_count == 1
    smtp_mock.assert_not_called()

    verify = test_db()
    try:
        approved_row = verify.get(AutomationExecution, approved_id)
        assert approved_row.status == "failed"
        assert approved_row.locked_by is None and approved_row.locked_at is None
        assert "e2e-org@example.com" not in (approved_row.error_message or "")
        approved_logs = _logs_for(verify, approved_id)
        assert approved_logs[-1].details["error_code"] == "notification_delivery_not_configured"

        rejected_row = verify.get(AutomationExecution, rejected_id)
        assert rejected_row.status == "cancelled"
        assert rejected_row.attempt_count == 0
    finally:
        verify.close()


def test_e2e_retry_is_not_reclaimed_before_next_retry_at(test_db, e2e_context):
    t0 = datetime(2026, 12, 29, 12, 0, tzinfo=UTC)
    db = test_db()
    try:
        workflow = create_automation_workflow(
            db,
            e2e_context["org_id"],
            e2e_context["owner_id"],
            AutomationWorkflowCreate(
                name="Retry Timing Workflow",
                trigger_type="manual",
                trigger_config={},
                workflow_config=VALID_READ_CONFIG.copy(),
            ),
        )
        execution = create_automation_execution(
            db,
            e2e_context["org_id"],
            e2e_context["owner_id"],
            AutomationExecutionCreate(workflow_id=workflow.id),
        )
        exec_id = execution.id
    finally:
        db.close()

    attempts_seen: list[int] = []

    def flaky_handler(ctx, cfg):
        attempts_seen.append(ctx.attempt_number)
        if ctx.attempt_number == 1:
            raise RetryableExecutionError("Transient glitch.", code="transient_test")
        return ExecutionResult(message="Recovered on attempt 2.", data={"recovered": True})

    registry = ActionExecutorRegistry()
    registry.register(_StubExecutor("read_business_data", flaky_handler))

    first = run_pending_executions(
        session_factory=test_db,
        registry=registry,
        worker_id="e2e-retry",
        now_provider=lambda: t0,
    )
    assert first.retried_count == 1
    assert attempts_seen == [1]

    # Before next_retry_at (+30s): must NOT be reclaimed.
    early = run_pending_executions(
        session_factory=test_db,
        registry=registry,
        worker_id="e2e-retry",
        now_provider=lambda: t0 + timedelta(seconds=29),
    )
    assert early.claimed_count == 0
    assert attempts_seen == [1]

    # At next_retry_at (+30s): reclaimed and completed as attempt 2.
    due = run_pending_executions(
        session_factory=test_db,
        registry=registry,
        worker_id="e2e-retry",
        now_provider=lambda: t0 + timedelta(seconds=30),
    )
    assert due.claimed_count == 1
    assert due.completed_count == 1
    assert attempts_seen == [1, 2]

    verify = test_db()
    try:
        row = verify.get(AutomationExecution, exec_id)
        assert row.status == "completed"
        assert row.attempt_count == 2
        assert row.output_data == {"recovered": True}
    finally:
        verify.close()


def test_postgresql_skip_locked_statement_compiles():
    stmt = (
        select(AutomationExecution.id)
        .where(
            AutomationExecution.status == "pending",
            AutomationExecution.locked_at.is_(None),
        )
        .with_for_update(skip_locked=True)
    )
    compiled = str(stmt.compile(dialect=postgresql.dialect()))
    assert "FOR UPDATE SKIP LOCKED" in compiled
