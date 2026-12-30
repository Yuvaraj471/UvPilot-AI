from datetime import UTC, datetime
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.core.database import Base
from app.models.automation_execution import AutomationExecution
from app.models.automation_workflow import AutomationWorkflow
from app.models.organization import Organization
from app.models.organization_membership import OrganizationMembership
from app.models.user import User
from app.schemas.automation_workflow import AutomationWorkflowCreate
from app.services.automation_workflow_service import create_automation_workflow
from app.services.scheduled_trigger_service import (
    dispatch_due_scheduled_workflows,
    get_due_scheduled_workflows,
)


@pytest.fixture
def test_db():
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
    db = test_db()

    organization = Organization(
        name="Scheduler Test Store",
        email=f"scheduler-{uuid4()}@example.com",
    )

    user = User(
        email=f"scheduler-owner-{uuid4()}@example.com",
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
    "subject": "Scheduled update",
    "message": "Your scheduled report is ready.",
}


def _create_scheduled_workflow(
    db,
    context,
    frequency,
    **schedule_fields,
):
    trigger_config = {
        "frequency": frequency,
        "timezone": "Asia/Kolkata",
        **schedule_fields,
    }

    workflow_data = AutomationWorkflowCreate(
        name=f"{frequency.title()} Schedule",
        trigger_type="scheduled",
        trigger_config=trigger_config,
        workflow_config=VALID_NOTIFICATION_CONFIG.copy(),
    )

    return create_automation_workflow(
        db,
        context["organization_id"],
        context["user_id"],
        workflow_data,
    )


def test_detects_due_hourly_workflow(test_db, automation_context):
    db = test_db()

    try:
        workflow = _create_scheduled_workflow(
            db,
            automation_context,
            "hourly",
            minute=47,
        )

        now = datetime(2026, 12, 24, 3, 17, tzinfo=UTC)

        due_workflows = get_due_scheduled_workflows(db, now)

        assert len(due_workflows) == 1
        assert due_workflows[0][0].id == workflow.id
        assert due_workflows[0][1] == "schedule:hourly:2026-12-24T08"

    finally:
        db.close()


def test_detects_due_daily_workflow(test_db, automation_context):
    db = test_db()

    try:
        workflow = _create_scheduled_workflow(
            db,
            automation_context,
            "daily",
            time="09:00",
        )

        now = datetime(2026, 12, 24, 3, 30, tzinfo=UTC)

        due_workflows = get_due_scheduled_workflows(db, now)

        assert len(due_workflows) == 1
        assert due_workflows[0][0].id == workflow.id
        assert due_workflows[0][1] == "schedule:daily:2026-12-24"

    finally:
        db.close()


def test_detects_due_weekly_workflow(test_db, automation_context):
    db = test_db()

    try:
        workflow = _create_scheduled_workflow(
            db,
            automation_context,
            "weekly",
            time="09:00",
            weekday="thursday",
        )

        now = datetime(2026, 12, 24, 3, 30, tzinfo=UTC)

        due_workflows = get_due_scheduled_workflows(db, now)

        assert len(due_workflows) == 1
        assert due_workflows[0][0].id == workflow.id
        assert due_workflows[0][1] == "schedule:weekly:2026-12-24"

    finally:
        db.close()


def test_ignores_workflow_when_schedule_is_not_due(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        _create_scheduled_workflow(
            db,
            automation_context,
            "daily",
            time="10:00",
        )

        now = datetime(2026, 12, 24, 3, 30, tzinfo=UTC)

        assert get_due_scheduled_workflows(db, now) == []

    finally:
        db.close()


def test_ignores_inactive_scheduled_workflow(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_scheduled_workflow(
            db,
            automation_context,
            "daily",
            time="09:00",
        )

        workflow.is_active = False
        db.commit()

        now = datetime(2026, 12, 24, 3, 30, tzinfo=UTC)

        assert get_due_scheduled_workflows(db, now) == []

    finally:
        db.close()


def test_rejects_naive_datetime(test_db):
    db = test_db()

    try:
        with pytest.raises(
            ValueError,
            match="timezone-aware",
        ):
            get_due_scheduled_workflows(
                db,
                datetime(2026, 12, 24, 9, 0),
            )

    finally:
        db.close()


def test_dispatch_creates_approval_required_execution(test_db, automation_context):
    db = test_db()

    try:
        workflow = _create_scheduled_workflow(
            db,
            automation_context,
            "daily",
            time="09:00",
        )

        now = datetime(2026, 12, 24, 3, 30, tzinfo=UTC)

        executions = dispatch_due_scheduled_workflows(db, now)

        assert len(executions) == 1

        execution = executions[0]

        assert execution.workflow_id == workflow.id
        assert execution.organization_id == automation_context["organization_id"]
        assert execution.status == "awaiting_approval"
        assert execution.requires_approval is True
        assert execution.risk_level == "high"
        assert execution.trigger_event_id == "schedule:daily:2026-12-24"
        assert execution.input_data["trigger_type"] == "scheduled"

    finally:
        db.close()


def test_dispatch_prevents_duplicate_execution(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        _create_scheduled_workflow(
            db,
            automation_context,
            "daily",
            time="09:00",
        )

        now = datetime(2026, 12, 24, 3, 30, tzinfo=UTC)

        first_dispatch = dispatch_due_scheduled_workflows(db, now)
        second_dispatch = dispatch_due_scheduled_workflows(db, now)

        executions = (
            db.query(AutomationExecution)
            .filter(AutomationExecution.trigger_event_id == "schedule:daily:2026-12-24")
            .all()
        )

        assert len(first_dispatch) == 1
        assert second_dispatch == []
        assert len(executions) == 1

    finally:
        db.close()


def test_dispatch_creates_execution_for_new_hourly_occurrence(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_scheduled_workflow(
            db,
            automation_context,
            "hourly",
            minute=47,
        )

        first_time = datetime(2026, 12, 24, 3, 17, tzinfo=UTC)
        second_time = datetime(2026, 12, 24, 4, 17, tzinfo=UTC)

        first_dispatch = dispatch_due_scheduled_workflows(db, first_time)
        second_dispatch = dispatch_due_scheduled_workflows(db, second_time)

        executions = (
            db.query(AutomationExecution)
            .filter(
                AutomationExecution.workflow_id == workflow.id,
            )
            .all()
        )

        assert len(first_dispatch) == 1
        assert len(second_dispatch) == 1
        assert len(executions) == 2

        assert first_dispatch[0].trigger_event_id == ("schedule:hourly:2026-12-24T08")
        assert second_dispatch[0].trigger_event_id == ("schedule:hourly:2026-12-24T09")

    finally:
        db.close()


def test_dispatch_persists_across_separate_sessions(
    test_db,
    automation_context,
):
    setup_db = test_db()
    try:
        workflow = _create_scheduled_workflow(
            setup_db,
            automation_context,
            "daily",
            time="09:00",
        )
        workflow_id = workflow.id
    finally:
        setup_db.close()

    dispatch_db = test_db()
    try:
        now = datetime(2026, 12, 24, 3, 30, tzinfo=UTC)
        created = dispatch_due_scheduled_workflows(dispatch_db, now)
        assert len(created) == 1
    finally:
        dispatch_db.close()

    verify_db = test_db()
    try:
        persisted = (
            verify_db.query(AutomationExecution)
            .filter(AutomationExecution.workflow_id == workflow_id)
            .all()
        )
        assert len(persisted) == 1
        assert persisted[0].trigger_event_id == "schedule:daily:2026-12-24"
    finally:
        verify_db.close()


def test_dispatch_duplicate_integrity_error_preserves_siblings(
    test_db,
    automation_context,
    monkeypatch,
):
    from sqlalchemy.exc import IntegrityError

    db = test_db()
    try:
        first_wf = _create_scheduled_workflow(
            db,
            automation_context,
            "daily",
            time="09:00",
        )
        second_wf = _create_scheduled_workflow(
            db,
            automation_context,
            "daily",
            time="09:00",
        )
        first_wf_id = first_wf.id
        second_wf_id = second_wf.id

        original_flush = db.flush
        flush_calls = 0

        def failing_second_flush(*args, **kwargs):
            nonlocal flush_calls
            flush_calls += 1
            if flush_calls == 2:
                raise IntegrityError("INSERT", {}, Exception("duplicate key"))
            return original_flush(*args, **kwargs)

        monkeypatch.setattr(db, "flush", failing_second_flush)

        now = datetime(2026, 12, 24, 3, 30, tzinfo=UTC)
        created = dispatch_due_scheduled_workflows(db, now)
        assert len(created) == 1
        assert created[0].workflow_id in {first_wf_id, second_wf_id}
        surviving_wf_id = created[0].workflow_id
    finally:
        db.close()

    verify_db = test_db()
    try:
        persisted = verify_db.query(AutomationExecution).all()
        assert len(persisted) == 1
        assert persisted[0].workflow_id == surviving_wf_id
    finally:
        verify_db.close()


def test_dispatch_skips_malformed_scheduled_trigger_config(
    test_db,
    automation_context,
):
    db = test_db()
    try:
        bad_wf = AutomationWorkflow(
            organization_id=automation_context["organization_id"],
            name="Malformed Schedule",
            trigger_type="scheduled",
            trigger_config={"frequency": "daily", "timezone": "Not/A_Zone", "time": "bad"},
            workflow_config=VALID_NOTIFICATION_CONFIG.copy(),
            created_by=automation_context["user_id"],
            is_active=True,
        )
        db.add(bad_wf)
        db.commit()

        good_wf = _create_scheduled_workflow(
            db,
            automation_context,
            "daily",
            time="09:00",
        )
        good_wf_id = good_wf.id

        now = datetime(2026, 12, 24, 3, 30, tzinfo=UTC)
        created = dispatch_due_scheduled_workflows(db, now)
        assert len(created) == 1
        assert created[0].workflow_id == good_wf_id
    finally:
        db.close()

    verify_db = test_db()
    try:
        persisted = verify_db.query(AutomationExecution).all()
        assert len(persisted) == 1
        assert persisted[0].workflow_id == good_wf_id
    finally:
        verify_db.close()


def test_scheduled_execution_captures_independent_action_snapshot(
    test_db,
    automation_context,
):
    from app.schemas.automation_workflow import AutomationWorkflowUpdate
    from app.services.automation_workflow_service import update_automation_workflow

    db = test_db()

    try:
        workflow = _create_scheduled_workflow(
            db,
            automation_context,
            "daily",
            time="09:00",
        )
        now = datetime(2026, 12, 24, 3, 30, tzinfo=UTC)
        created = dispatch_due_scheduled_workflows(db, now)
        assert len(created) == 1
        execution = created[0]
        execution_id = execution.id

        assert execution.action_snapshot == VALID_NOTIFICATION_CONFIG
        assert execution.action_snapshot is not workflow.workflow_config
        assert execution.input_data == {
            "trigger_type": "scheduled",
            "schedule": workflow.trigger_config,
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


def test_dispatch_skips_scheduled_workflow_with_unexpected_action_fields(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        bad_wf = AutomationWorkflow(
            organization_id=automation_context["organization_id"],
            name="Extra Field Schedule",
            trigger_type="scheduled",
            trigger_config={"frequency": "daily", "timezone": "Asia/Kolkata", "time": "09:00"},
            workflow_config={"action": "read_business_data", "extra": "unexpected"},
            created_by=automation_context["user_id"],
            is_active=True,
        )
        db.add(bad_wf)
        db.commit()

        now = datetime(2026, 12, 24, 3, 30, tzinfo=UTC)
        assert dispatch_due_scheduled_workflows(db, now) == []
    finally:
        db.close()


def test_scheduled_trigger_logs_omit_raw_config_and_exception_details(
    test_db,
    automation_context,
    monkeypatch,
    caplog,
):
    from sqlalchemy.exc import IntegrityError

    db = test_db()
    secret_tz = "Secret/Zone_Value"
    secret_action_value = "secret-notification-payload"
    secret_db_detail = "password=supersecret-db-value"
    secret_dispatch_detail = "internal-token-xyz"

    try:
        bad_trigger_wf = AutomationWorkflow(
            organization_id=automation_context["organization_id"],
            name="Secret Trigger Schedule",
            trigger_type="scheduled",
            trigger_config={"frequency": "daily", "timezone": secret_tz, "time": "bad"},
            workflow_config=VALID_NOTIFICATION_CONFIG.copy(),
            created_by=automation_context["user_id"],
            is_active=True,
        )
        bad_action_wf = AutomationWorkflow(
            organization_id=automation_context["organization_id"],
            name="Secret Action Schedule",
            trigger_type="scheduled",
            trigger_config={"frequency": "daily", "timezone": "Asia/Kolkata", "time": "09:00"},
            workflow_config={
                "action": "read_business_data",
                "extra": secret_action_value,
            },
            created_by=automation_context["user_id"],
            is_active=True,
        )
        db.add_all([bad_trigger_wf, bad_action_wf])
        db.commit()

        integrity_wf = _create_scheduled_workflow(db, automation_context, "daily", time="09:00")
        runtime_wf = _create_scheduled_workflow(db, automation_context, "daily", time="09:00")

        original_flush = db.flush
        flush_calls = 0

        def failing_flush(*args, **kwargs):
            nonlocal flush_calls
            flush_calls += 1
            if flush_calls == 1:
                raise IntegrityError("INSERT", {}, Exception(secret_db_detail))
            if flush_calls == 2:
                raise RuntimeError(secret_dispatch_detail)
            return original_flush(*args, **kwargs)

        monkeypatch.setattr(db, "flush", failing_flush)

        now = datetime(2026, 12, 24, 3, 30, tzinfo=UTC)
        with caplog.at_level("WARNING", logger="app.services.scheduled_trigger_service"):
            created = dispatch_due_scheduled_workflows(db, now)

        assert created == []
        assert integrity_wf.id != runtime_wf.id
        assert "invalid trigger config (error_type=ValidationError)" in caplog.text
        assert "invalid action policy (error_type=ValidationError)" in caplog.text
        assert "error_type=IntegrityError" in caplog.text
        assert "error_type=RuntimeError" in caplog.text
        assert secret_tz not in caplog.text
        assert secret_action_value not in caplog.text
        assert secret_db_detail not in caplog.text
        assert secret_dispatch_detail not in caplog.text
        assert "Traceback" not in caplog.text
        assert all(record.exc_info is None for record in caplog.records)
    finally:
        db.close()
