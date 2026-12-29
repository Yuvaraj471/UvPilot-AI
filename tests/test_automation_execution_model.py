from uuid import uuid4

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.core.database import Base
from app.models.automation_execution import AutomationExecution
from app.models.automation_execution_log import AutomationExecutionLog
from app.models.automation_workflow import AutomationWorkflow
from app.models.organization import Organization
from app.models.user import User


@pytest.fixture
def test_db():
    """Create an isolated SQLite database for each model test."""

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
def model_context(test_db):
    db = test_db()
    try:
        org = Organization(
            name="Runner Schema Org",
            email=f"runner-{uuid4()}@example.com",
        )
        user = User(
            email=f"runner-user-{uuid4()}@example.com",
            is_email_verified=True,
            is_active=True,
        )
        db.add_all([org, user])
        db.flush()

        workflow = AutomationWorkflow(
            organization_id=org.id,
            name="Schema Test Workflow",
            trigger_type="manual",
            trigger_config={},
            workflow_config={"action": "read_business_data"},
            created_by=user.id,
            is_active=True,
        )
        db.add(workflow)
        db.commit()

        return {
            "organization_id": org.id,
            "user_id": user.id,
            "workflow_id": workflow.id,
        }
    finally:
        db.close()


def test_execution_runner_column_defaults(test_db, model_context):
    db = test_db()
    try:
        execution = AutomationExecution(
            organization_id=model_context["organization_id"],
            workflow_id=model_context["workflow_id"],
        )
        db.add(execution)
        db.commit()
        db.refresh(execution)

        assert execution.attempt_count == 0
        assert execution.max_attempts == 3
        assert execution.action_snapshot is None
        assert execution.next_retry_at is None
        assert execution.locked_at is None
        assert execution.locked_by is None
        assert execution.updated_at is not None
    finally:
        db.close()


def test_action_snapshot_round_trips_nested_json(test_db, model_context):
    snapshot = {
        "action": "send_notification",
        "policy": {"risk_level": "high", "requires_approval": True},
        "meta": {"channels": ["email"], "attempt_window": 3},
    }

    db = test_db()
    try:
        execution = AutomationExecution(
            organization_id=model_context["organization_id"],
            workflow_id=model_context["workflow_id"],
            action_snapshot=snapshot,
        )
        db.add(execution)
        db.commit()
        execution_id = execution.id
    finally:
        db.close()

    verify_db = test_db()
    try:
        reloaded = verify_db.get(AutomationExecution, execution_id)
        assert reloaded is not None
        assert reloaded.action_snapshot == snapshot
    finally:
        verify_db.close()


def test_execution_rejects_negative_attempt_count(test_db, model_context):
    db = test_db()
    try:
        execution = AutomationExecution(
            organization_id=model_context["organization_id"],
            workflow_id=model_context["workflow_id"],
            attempt_count=-1,
        )
        db.add(execution)
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()
    finally:
        db.close()


def test_execution_rejects_zero_max_attempts(test_db, model_context):
    db = test_db()
    try:
        execution = AutomationExecution(
            organization_id=model_context["organization_id"],
            workflow_id=model_context["workflow_id"],
            max_attempts=0,
        )
        db.add(execution)
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()
    finally:
        db.close()


def test_execution_log_rejects_invalid_log_level(test_db, model_context):
    db = test_db()
    try:
        execution = AutomationExecution(
            organization_id=model_context["organization_id"],
            workflow_id=model_context["workflow_id"],
        )
        db.add(execution)
        db.commit()

        bad_log = AutomationExecutionLog(
            organization_id=model_context["organization_id"],
            execution_id=execution.id,
            step_name="runner",
            log_level="fatal",
            message="Unsupported level.",
        )
        db.add(bad_log)
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()
    finally:
        db.close()


@pytest.mark.parametrize(
    "level",
    ["debug", "info", "warning", "error", "critical"],
)
def test_execution_log_accepts_all_allowed_levels(test_db, model_context, level):
    db = test_db()
    try:
        execution = AutomationExecution(
            organization_id=model_context["organization_id"],
            workflow_id=model_context["workflow_id"],
        )
        db.add(execution)
        db.commit()

        log = AutomationExecutionLog(
            organization_id=model_context["organization_id"],
            execution_id=execution.id,
            step_name="runner",
            log_level=level,
            message=f"Entry at {level} level.",
        )
        db.add(log)
        db.commit()
        db.refresh(log)

        assert log.log_level == level
    finally:
        db.close()


def test_metadata_contains_runner_indexes_and_constraints():
    executions_table = Base.metadata.tables["automation_executions"]
    logs_table = Base.metadata.tables["automation_execution_logs"]

    index_columns = {
        idx.name: [col.name for col in idx.columns] for idx in executions_table.indexes
    }
    assert index_columns["ix_automation_executions_poll"] == [
        "status",
        "next_retry_at",
        "created_at",
    ]
    assert index_columns["ix_automation_executions_status_locked_at"] == [
        "status",
        "locked_at",
    ]

    execution_constraints = {c.name for c in executions_table.constraints if c.name}
    assert "ck_automation_execution_attempt_count" in execution_constraints
    assert "ck_automation_execution_max_attempts" in execution_constraints

    log_constraints = {c.name for c in logs_table.constraints if c.name}
    assert "ck_automation_execution_log_level" in log_constraints
