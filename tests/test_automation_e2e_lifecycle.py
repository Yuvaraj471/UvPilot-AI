import json
import smtplib
import ssl
from datetime import UTC, datetime, timedelta
from unittest.mock import Mock

import pytest
from pydantic import SecretStr
from sqlalchemy import create_engine, event, select
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.core.config import settings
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


def _configure_smtp_settings(monkeypatch, *, enabled: bool = True) -> None:
    """Populate synthetic SMTP settings without reading or touching .env."""

    monkeypatch.setattr(settings, "AUTOMATION_NOTIFICATIONS_ENABLED", enabled)
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.test.local")
    monkeypatch.setattr(settings, "SMTP_PORT", 587)
    monkeypatch.setattr(settings, "SMTP_USERNAME", "smtp-user-sentinel")
    monkeypatch.setattr(settings, "SMTP_PASSWORD", SecretStr("smtp-password-sentinel"))
    monkeypatch.setattr(settings, "SMTP_FROM_EMAIL", "noreply@uvpilot.test")
    monkeypatch.setattr(settings, "SMTP_FROM_NAME", "UvPilot Test")
    monkeypatch.setattr(settings, "SMTP_USE_TLS", True)


def _install_fake_smtp(monkeypatch, *, send_side_effect=None):
    """Patch smtplib.SMTP and ssl.create_default_context with an in-memory spy."""

    sent_messages = []
    connections = []
    side_effect_iter = iter(send_side_effect) if isinstance(send_side_effect, list) else None

    class _FakeSMTP:
        def __init__(self, host, port, timeout=None):
            self.host = host
            self.port = port
            self.timeout = timeout
            self.events = []
            connections.append(self)

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            self.events.append("exit")
            return False

        def ehlo(self):
            self.events.append("ehlo")

        def starttls(self, context=None):
            self.events.append("starttls")

        def login(self, username, password):
            self.events.append(("login", username))

        def send_message(self, message):
            self.events.append("send_message")
            if side_effect_iter is not None:
                effect = next(side_effect_iter)
                if isinstance(effect, BaseException):
                    raise effect
            elif callable(send_side_effect):
                send_side_effect(message)
            elif isinstance(send_side_effect, BaseException):
                raise send_side_effect
            sent_messages.append(message)
            return {}

    monkeypatch.setattr(ssl, "create_default_context", Mock(return_value=Mock()))
    monkeypatch.setattr(smtplib, "SMTP", _FakeSMTP)
    return connections, sent_messages


def _assert_no_sensitive_data(execution: AutomationExecution, logs, secrets: tuple[str, ...]):
    blob = json.dumps(
        {
            "output_data": execution.output_data,
            "error_message": execution.error_message,
            "logs": [{"message": log.message, "details": log.details} for log in logs],
        }
    )
    for secret in secrets:
        assert secret not in blob


def test_e2e_approval_rejection_and_safe_deferred_notification(
    test_db,
    e2e_context,
    monkeypatch,
):
    _configure_smtp_settings(monkeypatch, enabled=False)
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
        assert approved_row.next_retry_at is None
        assert approved_row.locked_by is None and approved_row.locked_at is None
        approved_logs = _logs_for(verify, approved_id)
        assert approved_logs[-1].details["error_code"] == "notification_delivery_not_configured"
        _assert_no_sensitive_data(
            approved_row,
            approved_logs,
            (
                "e2e-org@example.com",
                VALID_NOTIFY_CONFIG["subject"],
                VALID_NOTIFY_CONFIG["message"],
                "smtp-password-sentinel",
                "smtp.test.local",
            ),
        )

        rejected_row = verify.get(AutomationExecution, rejected_id)
        assert rejected_row.status == "cancelled"
        assert rejected_row.attempt_count == 0
    finally:
        verify.close()


def test_e2e_notification_delivery_succeeds_via_mocked_smtp(
    test_db,
    e2e_context,
    monkeypatch,
):
    _configure_smtp_settings(monkeypatch, enabled=True)
    connections, sent_messages = _install_fake_smtp(monkeypatch)

    db = test_db()
    try:
        member_user = User(
            email="verified.member@example.com",
            is_active=True,
            is_email_verified=True,
        )
        db.add(member_user)
        db.flush()
        membership = OrganizationMembership(
            organization_id=e2e_context["org_id"],
            user_id=member_user.id,
            role="staff",
            is_active=True,
        )
        db.add(membership)
        db.commit()

        config = {
            "action": "send_notification",
            "recipient_type": "member",
            "member_id": str(membership.id),
            "subject": "Quarterly report ready",
            "message": "Line one.\nLine two for review.",
        }
        workflow = create_automation_workflow(
            db,
            e2e_context["org_id"],
            e2e_context["owner_id"],
            AutomationWorkflowCreate(
                name="Member Notification E2E",
                trigger_type="manual",
                trigger_config={},
                workflow_config=config,
            ),
        )
        execution = create_automation_execution(
            db,
            e2e_context["org_id"],
            e2e_context["owner_id"],
            AutomationExecutionCreate(workflow_id=workflow.id),
        )
        exec_id = execution.id
        assert execution.status == "awaiting_approval"

        # Approval moves awaiting_approval -> pending.
        approve_automation_execution(
            db,
            e2e_context["org_id"],
            exec_id,
            e2e_context["manager_id"],
        )
    finally:
        db.close()

    summary = run_pending_executions(session_factory=test_db, worker_id="e2e-smtp-ok")
    assert summary.claimed_count == 1
    assert summary.completed_count == 1
    assert summary.retried_count == 0
    assert summary.failed_count == 0

    expected_mid = f"<uvpilot-exec-{exec_id}@uvpilot.test>"
    assert len(connections) == 1
    assert connections[0].host == "smtp.test.local"
    assert connections[0].port == 587
    assert "starttls" in connections[0].events
    assert ("login", "smtp-user-sentinel") in connections[0].events
    assert len(sent_messages) == 1

    msg = sent_messages[0]
    assert msg["To"] == "verified.member@example.com"
    assert msg["Subject"] == "Quarterly report ready"
    assert msg["Message-ID"] == expected_mid
    plain_body = msg.get_body(preferencelist=("plain",)).get_content()
    assert "Line one.\nLine two for review." in plain_body
    assert "E2E Org" in plain_body

    verify = test_db()
    try:
        row = verify.get(AutomationExecution, exec_id)
        assert row.status == "completed"
        assert row.attempt_count == 1
        assert row.error_message is None
        assert row.completed_at is not None
        assert row.next_retry_at is None
        assert row.locked_at is None and row.locked_by is None
        assert row.output_data == {
            "recipient_type": "member",
            "provider": "smtp",
            "message_id": expected_mid,
        }
        logs = _logs_for(verify, exec_id)
        assert [log.step_name for log in logs] == [
            "approval",
            "execution",
            "send_notification",
        ]
        _assert_no_sensitive_data(
            row,
            logs,
            (
                "verified.member@example.com",
                "Quarterly report ready",
                "Line one.",
                "Line two for review.",
                "smtp-password-sentinel",
                "smtp.test.local",
            ),
        )
    finally:
        verify.close()


def test_e2e_notification_transient_smtp_failures_retry_and_complete(
    test_db,
    e2e_context,
    monkeypatch,
):
    _configure_smtp_settings(monkeypatch, enabled=True)
    connections, sent_messages = _install_fake_smtp(
        monkeypatch,
        send_side_effect=[
            smtplib.SMTPServerDisconnected("Connection dropped secret-host-1"),
            smtplib.SMTPResponseException(451, b"Temporary deferral secret-host-2"),
            None,
        ],
    )
    t0 = datetime(2026, 12, 29, 14, 0, tzinfo=UTC)

    db = test_db()
    try:
        workflow = create_automation_workflow(
            db,
            e2e_context["org_id"],
            e2e_context["owner_id"],
            AutomationWorkflowCreate(
                name="Retryable SMTP Notification",
                trigger_type="manual",
                trigger_config={},
                workflow_config=VALID_NOTIFY_CONFIG.copy(),
            ),
        )
        execution = create_automation_execution(
            db,
            e2e_context["org_id"],
            e2e_context["owner_id"],
            AutomationExecutionCreate(workflow_id=workflow.id),
        )
        exec_id = execution.id
        approve_automation_execution(
            db,
            e2e_context["org_id"],
            exec_id,
            e2e_context["manager_id"],
        )
    finally:
        db.close()

    expected_mid = f"<uvpilot-exec-{exec_id}@uvpilot.test>"

    # Attempt 1: SMTPServerDisconnected -> pending with +30s backoff.
    s1 = run_pending_executions(
        session_factory=test_db,
        worker_id="e2e-smtp-retry-1",
        now_provider=lambda: t0,
    )
    assert s1.claimed_count == 1 and s1.retried_count == 1

    # Not due yet at +29s.
    early = run_pending_executions(
        session_factory=test_db,
        worker_id="e2e-smtp-retry-early",
        now_provider=lambda: t0 + timedelta(seconds=29),
    )
    assert early.claimed_count == 0
    assert len(connections) == 1

    verify = test_db()
    try:
        after_1 = verify.get(AutomationExecution, exec_id)
        assert after_1.status == "pending"
        assert after_1.attempt_count == 1
        assert after_1.next_retry_at is not None
        retry_1 = (
            after_1.next_retry_at.replace(tzinfo=UTC)
            if after_1.next_retry_at.tzinfo is None
            else after_1.next_retry_at.astimezone(UTC)
        )
        assert retry_1 == t0 + timedelta(seconds=30)
    finally:
        verify.close()

    # Attempt 2 at +30s: SMTP 451 -> pending with +60s backoff.
    s2 = run_pending_executions(
        session_factory=test_db,
        worker_id="e2e-smtp-retry-2",
        now_provider=lambda: t0 + timedelta(seconds=30),
    )
    assert s2.claimed_count == 1 and s2.retried_count == 1

    verify = test_db()
    try:
        after_2 = verify.get(AutomationExecution, exec_id)
        assert after_2.status == "pending"
        assert after_2.attempt_count == 2
        retry_2 = (
            after_2.next_retry_at.replace(tzinfo=UTC)
            if after_2.next_retry_at.tzinfo is None
            else after_2.next_retry_at.astimezone(UTC)
        )
        assert retry_2 == t0 + timedelta(seconds=90)
    finally:
        verify.close()

    # Attempt 3 at +90s: succeeds.
    s3 = run_pending_executions(
        session_factory=test_db,
        worker_id="e2e-smtp-retry-3",
        now_provider=lambda: t0 + timedelta(seconds=90),
    )
    assert s3.claimed_count == 1 and s3.completed_count == 1
    assert len(connections) == 3
    assert len(sent_messages) == 1
    assert sent_messages[0]["Message-ID"] == expected_mid

    verify = test_db()
    try:
        final = verify.get(AutomationExecution, exec_id)
        assert final.status == "completed"
        assert final.attempt_count == 3
        assert final.error_message is None
        assert final.next_retry_at is None
        assert final.locked_at is None and final.locked_by is None
        assert final.output_data == {
            "recipient_type": "organization",
            "provider": "smtp",
            "message_id": expected_mid,
        }
        logs = _logs_for(verify, exec_id)
        assert [log.step_name for log in logs] == [
            "approval",
            "execution",
            "send_notification",
            "execution",
            "send_notification",
            "execution",
            "send_notification",
        ]
        attempt_logs = [log for log in logs if log.step_name == "send_notification"]
        assert [log.log_level for log in attempt_logs] == ["warning", "warning", "info"]
        assert [log.details["attempt_number"] for log in attempt_logs] == [1, 2, 3]
        assert attempt_logs[0].details["error_code"] == "smtp_transient_error"
        assert attempt_logs[1].details["error_code"] == "smtp_transient_error"
        assert attempt_logs[2].details["status"] == "completed"
        _assert_no_sensitive_data(
            final,
            logs,
            (
                "e2e-org@example.com",
                VALID_NOTIFY_CONFIG["subject"],
                VALID_NOTIFY_CONFIG["message"],
                "secret-host-1",
                "secret-host-2",
                "smtp-password-sentinel",
            ),
        )
    finally:
        verify.close()


@pytest.mark.parametrize(
    ("smtp_exc", "expected_code", "raw_secret"),
    [
        (
            smtplib.SMTPAuthenticationError(535, b"Bad credentials raw-secret-pass"),
            "smtp_auth_failed",
            "raw-secret-pass",
        ),
        (
            smtplib.SMTPResponseException(550, b"Mailbox unavailable raw-secret-rcpt"),
            "smtp_permanent_error",
            "raw-secret-rcpt",
        ),
    ],
)
def test_e2e_notification_permanent_smtp_failure_does_not_retry_or_leak(
    test_db,
    e2e_context,
    monkeypatch,
    smtp_exc,
    expected_code,
    raw_secret,
):
    _configure_smtp_settings(monkeypatch, enabled=True)
    connections, sent_messages = _install_fake_smtp(monkeypatch, send_side_effect=smtp_exc)

    db = test_db()
    try:
        workflow = create_automation_workflow(
            db,
            e2e_context["org_id"],
            e2e_context["owner_id"],
            AutomationWorkflowCreate(
                name="Permanent SMTP Failure",
                trigger_type="manual",
                trigger_config={},
                workflow_config=VALID_NOTIFY_CONFIG.copy(),
            ),
        )
        execution = create_automation_execution(
            db,
            e2e_context["org_id"],
            e2e_context["owner_id"],
            AutomationExecutionCreate(workflow_id=workflow.id),
        )
        exec_id = execution.id
        approve_automation_execution(
            db,
            e2e_context["org_id"],
            exec_id,
            e2e_context["manager_id"],
        )
    finally:
        db.close()

    summary = run_pending_executions(session_factory=test_db, worker_id="e2e-smtp-perm")
    assert summary.claimed_count == 1
    assert summary.failed_count == 1
    assert summary.retried_count == 0
    assert len(connections) == 1
    assert sent_messages == []

    # Subsequent tick must not retry.
    follow_up = run_pending_executions(session_factory=test_db, worker_id="e2e-smtp-perm-2")
    assert follow_up.claimed_count == 0
    assert len(connections) == 1

    verify = test_db()
    try:
        row = verify.get(AutomationExecution, exec_id)
        assert row.status == "failed"
        assert row.attempt_count == 1
        assert row.next_retry_at is None
        assert row.completed_at is not None
        assert row.locked_at is None and row.locked_by is None
        logs = _logs_for(verify, exec_id)
        assert logs[-1].step_name == "send_notification"
        assert logs[-1].log_level == "error"
        assert logs[-1].details["error_code"] == expected_code
        _assert_no_sensitive_data(
            row,
            logs,
            (
                raw_secret,
                "e2e-org@example.com",
                VALID_NOTIFY_CONFIG["subject"],
                VALID_NOTIFY_CONFIG["message"],
                "smtp-password-sentinel",
                "smtp.test.local",
                "Bad credentials",
                "Mailbox unavailable",
            ),
        )
    finally:
        verify.close()


def test_e2e_notification_retry_exhaustion_stops_at_max_attempts(
    test_db,
    e2e_context,
    monkeypatch,
):
    _configure_smtp_settings(monkeypatch, enabled=True)
    connections, sent_messages = _install_fake_smtp(
        monkeypatch,
        send_side_effect=[
            smtplib.SMTPServerDisconnected("drop-1"),
            smtplib.SMTPResponseException(450, b"defer-2"),
            smtplib.SMTPConnectError(421, b"busy-3"),
        ],
    )
    t0 = datetime(2026, 12, 29, 15, 0, tzinfo=UTC)

    db = test_db()
    try:
        workflow = create_automation_workflow(
            db,
            e2e_context["org_id"],
            e2e_context["owner_id"],
            AutomationWorkflowCreate(
                name="Retry Exhaustion Workflow",
                trigger_type="manual",
                trigger_config={},
                workflow_config=VALID_NOTIFY_CONFIG.copy(),
            ),
        )
        execution = create_automation_execution(
            db,
            e2e_context["org_id"],
            e2e_context["owner_id"],
            AutomationExecutionCreate(workflow_id=workflow.id),
        )
        exec_id = execution.id
        assert execution.max_attempts == 3
        approve_automation_execution(
            db,
            e2e_context["org_id"],
            exec_id,
            e2e_context["manager_id"],
        )
    finally:
        db.close()

    r1 = run_pending_executions(
        session_factory=test_db, worker_id="e2e-exhaust-1", now_provider=lambda: t0
    )
    r2 = run_pending_executions(
        session_factory=test_db,
        worker_id="e2e-exhaust-2",
        now_provider=lambda: t0 + timedelta(seconds=30),
    )
    r3 = run_pending_executions(
        session_factory=test_db,
        worker_id="e2e-exhaust-3",
        now_provider=lambda: t0 + timedelta(seconds=90),
    )
    r4 = run_pending_executions(
        session_factory=test_db,
        worker_id="e2e-exhaust-4",
        now_provider=lambda: t0 + timedelta(hours=1),
    )

    assert (r1.retried_count, r2.retried_count, r3.failed_count, r4.claimed_count) == (1, 1, 1, 0)
    assert len(connections) == 3
    assert sent_messages == []

    verify = test_db()
    try:
        row = verify.get(AutomationExecution, exec_id)
        assert row.status == "failed"
        assert row.attempt_count == 3
        assert row.next_retry_at is None
        assert row.completed_at is not None
        logs = _logs_for(verify, exec_id)
        notif_logs = [log for log in logs if log.step_name == "send_notification"]
        assert [log.log_level for log in notif_logs] == ["warning", "warning", "error"]
        assert [log.details["attempt_number"] for log in notif_logs] == [1, 2, 3]
        assert notif_logs[-1].details["error_code"] == "smtp_transient_error"
        _assert_no_sensitive_data(
            row,
            logs,
            ("drop-1", "defer-2", "busy-3", "e2e-org@example.com", "smtp-password-sentinel"),
        )
    finally:
        verify.close()


@pytest.mark.parametrize(
    ("case", "expected_status", "expected_detail_key", "expected_detail_value"),
    [
        ("cross_org_member", "failed", "error_code", "recipient_not_found"),
        ("inactive_org", "cancelled", "reason", "organization_inactive"),
        ("inactive_membership", "failed", "error_code", "recipient_inactive"),
        ("inactive_user", "failed", "error_code", "recipient_inactive"),
        ("unverified_user", "failed", "error_code", "recipient_unverified"),
    ],
)
def test_e2e_notification_enforces_org_isolation_and_recipient_authorization(
    test_db,
    e2e_context,
    monkeypatch,
    case,
    expected_status,
    expected_detail_key,
    expected_detail_value,
):
    _configure_smtp_settings(monkeypatch, enabled=True)
    smtp_mock = Mock(side_effect=AssertionError("SMTP must never be called"))
    monkeypatch.setattr(smtplib, "SMTP", smtp_mock)

    db = test_db()
    try:
        other_user = User(
            email="target@example.com",
            is_active=(case != "inactive_user"),
            is_email_verified=(case != "unverified_user"),
        )
        db.add(other_user)
        db.flush()

        membership_org_id = (
            e2e_context["other_org_id"] if case == "cross_org_member" else e2e_context["org_id"]
        )
        membership = OrganizationMembership(
            organization_id=membership_org_id,
            user_id=other_user.id,
            role="staff",
            is_active=(case != "inactive_membership"),
        )
        db.add(membership)
        db.commit()

        workflow = create_automation_workflow(
            db,
            e2e_context["org_id"],
            e2e_context["owner_id"],
            AutomationWorkflowCreate(
                name=f"Auth Case {case}",
                trigger_type="manual",
                trigger_config={},
                workflow_config={
                    "action": "send_notification",
                    "recipient_type": "member",
                    "member_id": str(membership.id),
                    "subject": "Authorization check",
                    "message": "Should never be sent.",
                },
            ),
        )
        execution = create_automation_execution(
            db,
            e2e_context["org_id"],
            e2e_context["owner_id"],
            AutomationExecutionCreate(workflow_id=workflow.id),
        )
        exec_id = execution.id
        approve_automation_execution(
            db,
            e2e_context["org_id"],
            exec_id,
            e2e_context["manager_id"],
        )

        if case == "inactive_org":
            org = db.get(Organization, e2e_context["org_id"])
            org.is_active = False
            db.commit()
    finally:
        db.close()

    run_pending_executions(session_factory=test_db, worker_id=f"e2e-auth-{case}")
    smtp_mock.assert_not_called()

    verify = test_db()
    try:
        row = verify.get(AutomationExecution, exec_id)
        assert row.status == expected_status
        logs = _logs_for(verify, exec_id)
        assert logs[-1].details[expected_detail_key] == expected_detail_value
        _assert_no_sensitive_data(
            row,
            logs,
            ("target@example.com", "Authorization check", "Should never be sent."),
        )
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
