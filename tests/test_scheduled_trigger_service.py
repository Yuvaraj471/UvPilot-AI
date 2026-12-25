from datetime import UTC, datetime
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.core.database import Base
from app.models.automation_execution import AutomationExecution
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
        workflow_config={"action": "send_notification"},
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
