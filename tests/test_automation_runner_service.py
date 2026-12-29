from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import create_engine, event, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.core.database import Base
from app.models.automation_execution import AutomationExecution
from app.models.automation_execution_log import AutomationExecutionLog
from app.models.automation_workflow import AutomationWorkflow
from app.models.organization import Organization
from app.models.user import User
from app.services.automation_executors import (
    ActionExecutorRegistry,
    ExecutionContext,
    ExecutionResult,
    PermanentExecutionError,
    RetryableExecutionError,
)
from app.services.automation_runner_service import (
    MAX_WORKER_ID_LENGTH,
    calculate_retry_delay_seconds,
    claim_pending_executions,
    generate_worker_id,
    persist_execution_outcome,
    recover_stale_executions,
    run_pending_executions,
)

VALID_READ_CONFIG = {"action": "read_business_data"}
VALID_NOTIFY_CONFIG = {
    "action": "send_notification",
    "recipient_type": "organization",
    "subject": "Status update",
    "message": "Your workflow notification.",
}


class _StubExecutor:
    def __init__(
        self,
        action_name: str,
        handler,
    ) -> None:
        self.action_name = action_name
        self._handler = handler

    def execute(
        self,
        context: ExecutionContext,
        action_config: dict[str, Any],
    ) -> ExecutionResult:
        return self._handler(context, action_config)


@pytest.fixture
def test_db():
    """Create an isolated SQLite database session factory for runner tests."""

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
def seed_base(test_db):
    db = test_db()
    try:
        org = Organization(name="Runner Org", email="runner-org@example.com", is_active=True)
        owner = User(email="owner@example.com", is_active=True, is_email_verified=True)
        approver = User(email="approver@example.com", is_active=True, is_email_verified=True)
        db.add_all([org, owner, approver])
        db.flush()

        wf = AutomationWorkflow(
            organization_id=org.id,
            name="Read Workflow",
            trigger_type="manual",
            trigger_config={},
            workflow_config=VALID_READ_CONFIG.copy(),
            is_active=True,
            created_by=owner.id,
        )
        db.add(wf)
        db.commit()

        return {
            "org_id": org.id,
            "owner_id": owner.id,
            "approver_id": approver.id,
            "workflow_id": wf.id,
        }
    finally:
        db.close()


def _create_execution(db, seed, **overrides) -> AutomationExecution:
    defaults: dict[str, Any] = {
        "organization_id": seed["org_id"],
        "workflow_id": seed["workflow_id"],
        "requested_by": seed["owner_id"],
        "status": "pending",
        "risk_level": "low",
        "requires_approval": False,
        "action_snapshot": VALID_READ_CONFIG.copy(),
        "input_data": {},
        "attempt_count": 0,
        "max_attempts": 3,
    }
    defaults.update(overrides)
    execution = AutomationExecution(**defaults)
    db.add(execution)
    db.commit()
    db.refresh(execution)
    return execution


def _logs_for(db, execution_id) -> list[AutomationExecutionLog]:
    return list(
        db.scalars(
            select(AutomationExecutionLog)
            .where(AutomationExecutionLog.execution_id == execution_id)
            .order_by(AutomationExecutionLog.created_at.asc())
        ).all()
    )


# --- Worker ID & Backoff ---


def test_generate_worker_id_is_unique_and_bounded():
    ids = {generate_worker_id() for _ in range(25)}
    assert len(ids) == 25
    assert all(1 <= len(worker_id) <= MAX_WORKER_ID_LENGTH for worker_id in ids)


def test_calculate_retry_delay_seconds_exponential_and_capped():
    assert calculate_retry_delay_seconds(1) == 30
    assert calculate_retry_delay_seconds(2) == 60
    assert calculate_retry_delay_seconds(3) == 120
    assert calculate_retry_delay_seconds(10, base_seconds=30, max_seconds=900) == 900
    assert calculate_retry_delay_seconds(100, base_seconds=30, max_seconds=900) == 900


@pytest.mark.parametrize(
    ("args", "exc_type"),
    [
        ((True,), TypeError),
        ((1, True, 900), TypeError),
        ((1, 30, False), TypeError),
        (("1",), TypeError),
        ((0,), ValueError),
        ((-1,), ValueError),
        ((1, 0, 900), ValueError),
        ((1, 60, 30), ValueError),
    ],
)
def test_calculate_retry_delay_seconds_rejects_invalid_inputs(args, exc_type):
    with pytest.raises(exc_type):
        calculate_retry_delay_seconds(*args)


# --- Claiming ---


def test_claim_pending_executions_claims_due_and_skips_ineligible(test_db, seed_base):
    now = datetime(2026, 12, 29, 12, 0, tzinfo=UTC)
    db = test_db()
    try:
        due = _create_execution(db, seed_base, next_retry_at=now - timedelta(seconds=1))
        future = _create_execution(db, seed_base, next_retry_at=now + timedelta(seconds=60))
        running = _create_execution(
            db,
            seed_base,
            status="running",
            locked_at=now,
            locked_by="other-worker",
        )
        awaiting = _create_execution(
            db,
            seed_base,
            status="awaiting_approval",
            requires_approval=True,
            risk_level="high",
            action_snapshot=VALID_NOTIFY_CONFIG.copy(),
        )

        claimed = claim_pending_executions(db, worker_id="worker-a", now=now, batch_size=5)
        assert [c.id for c in claimed] == [due.id]
        assert claimed[0].attempt_number == 1

        reloaded_due = db.get(AutomationExecution, due.id)
        assert reloaded_due is not None
        assert reloaded_due.status == "running"
        assert reloaded_due.attempt_count == 1
        assert reloaded_due.locked_by == "worker-a"
        assert reloaded_due.locked_at == now.replace(tzinfo=None) or reloaded_due.locked_at == now
        assert reloaded_due.started_at is not None

        logs = _logs_for(db, due.id)
        assert len(logs) == 1
        assert logs[0].step_name == "execution"
        assert logs[0].log_level == "info"

        assert db.get(AutomationExecution, future.id).status == "pending"
        assert db.get(AutomationExecution, running.id).status == "running"
        assert db.get(AutomationExecution, awaiting.id).status == "awaiting_approval"
    finally:
        db.close()


def test_claim_preserves_started_at_enforces_batch_and_prevents_double_claim(test_db, seed_base):
    now = datetime(2026, 12, 29, 12, 0, tzinfo=UTC)
    original_started = datetime(2026, 12, 29, 11, 0, tzinfo=UTC)

    db_seed = test_db()
    try:
        first = _create_execution(
            db_seed,
            seed_base,
            started_at=original_started,
            attempt_count=1,
            created_at=now - timedelta(minutes=3),
        )
        _create_execution(db_seed, seed_base, created_at=now - timedelta(minutes=2))
        _create_execution(db_seed, seed_base, created_at=now - timedelta(minutes=1))
        first_id = first.id
    finally:
        db_seed.close()

    db_w1 = test_db()
    db_w2 = test_db()
    try:
        claimed_w1 = claim_pending_executions(db_w1, worker_id="w1", now=now, batch_size=2)
        claimed_w2 = claim_pending_executions(db_w2, worker_id="w2", now=now, batch_size=2)

        assert len(claimed_w1) == 2
        assert len(claimed_w2) == 1
        assert {c.id for c in claimed_w1}.isdisjoint({c.id for c in claimed_w2})

        reloaded = db_w1.get(AutomationExecution, first_id)
        assert reloaded is not None
        assert reloaded.attempt_count == 2
        assert reloaded.started_at.replace(tzinfo=UTC) == original_started
    finally:
        db_w1.close()
        db_w2.close()


# --- Pre-flight safety ---


def test_preflight_cancels_inactive_workflow_including_approved_execution(test_db, seed_base):
    now = datetime(2026, 12, 29, 12, 0, tzinfo=UTC)
    db = test_db()
    try:
        wf = db.get(AutomationWorkflow, seed_base["workflow_id"])
        wf.is_active = False
        db.commit()

        ordinary = _create_execution(db, seed_base)
        approved = _create_execution(
            db,
            seed_base,
            risk_level="high",
            requires_approval=True,
            approved_by=seed_base["approver_id"],
            approved_at=now - timedelta(minutes=5),
            action_snapshot=VALID_NOTIFY_CONFIG.copy(),
        )

        claimed = claim_pending_executions(db, worker_id="worker-a", now=now)
        assert claimed == []

        for exec_id in (ordinary.id, approved.id):
            row = db.get(AutomationExecution, exec_id)
            assert row.status == "cancelled"
            assert row.completed_at is not None
            logs = _logs_for(db, exec_id)
            assert len(logs) == 1
            assert logs[0].log_level == "warning"
            assert logs[0].details["reason"] == "workflow_inactive"
    finally:
        db.close()


def test_preflight_handles_inactive_organization(test_db, seed_base):
    now = datetime(2026, 12, 29, 12, 0, tzinfo=UTC)
    db = test_db()
    try:
        org = db.get(Organization, seed_base["org_id"])
        org.is_active = False
        db.commit()

        execution = _create_execution(db, seed_base)
        claimed = claim_pending_executions(db, worker_id="worker-a", now=now)
        assert claimed == []

        reloaded = db.get(AutomationExecution, execution.id)
        assert reloaded.status == "cancelled"
        assert _logs_for(db, execution.id)[0].details["reason"] == "organization_inactive"
    finally:
        db.close()


def test_preflight_fails_closed_on_null_or_invalid_snapshot_without_fallback(test_db, seed_base):
    now = datetime(2026, 12, 29, 12, 0, tzinfo=UTC)
    db = test_db()
    try:
        null_snap = _create_execution(db, seed_base, action_snapshot=None)
        invalid_snap = _create_execution(
            db,
            seed_base,
            action_snapshot={"action": "read_business_data", "secret_key": "do-not-leak"},
        )

        claimed = claim_pending_executions(db, worker_id="worker-a", now=now)
        assert claimed == []

        null_row = db.get(AutomationExecution, null_snap.id)
        assert null_row.status == "failed"
        assert null_row.completed_at is not None
        assert _logs_for(db, null_snap.id)[0].details["reason"] == "missing_action_snapshot"

        bad_row = db.get(AutomationExecution, invalid_snap.id)
        assert bad_row.status == "failed"
        assert "do-not-leak" not in (bad_row.error_message or "")
        assert _logs_for(db, invalid_snap.id)[0].details["reason"] == "invalid_action_snapshot"
    finally:
        db.close()


def test_preflight_requires_both_approved_by_and_approved_at(test_db, seed_base):
    now = datetime(2026, 12, 29, 12, 0, tzinfo=UTC)
    db = test_db()
    try:
        missing_both = _create_execution(
            db,
            seed_base,
            requires_approval=True,
            risk_level="high",
            action_snapshot=VALID_NOTIFY_CONFIG.copy(),
        )
        missing_at = _create_execution(
            db,
            seed_base,
            requires_approval=False,  # policy re-derivation still demands approval!
            risk_level="low",
            approved_by=seed_base["approver_id"],
            approved_at=None,
            action_snapshot=VALID_NOTIFY_CONFIG.copy(),
        )
        missing_by = _create_execution(
            db,
            seed_base,
            requires_approval=True,
            risk_level="high",
            approved_by=None,
            approved_at=now,
            action_snapshot=VALID_NOTIFY_CONFIG.copy(),
        )

        assert claim_pending_executions(db, worker_id="worker-a", now=now) == []

        for exec_id in (missing_both.id, missing_at.id, missing_by.id):
            row = db.get(AutomationExecution, exec_id)
            assert row.status == "failed"
            assert _logs_for(db, exec_id)[0].details["reason"] == "approval_required"
    finally:
        db.close()


# --- Execution, Session Separation & Outcomes ---


def test_run_pending_executions_closes_sessions_before_executor_and_completes(test_db, seed_base):
    now = datetime(2026, 12, 29, 12, 0, tzinfo=UTC)
    db = test_db()
    try:
        execution = _create_execution(db, seed_base)
        execution_id = execution.id
    finally:
        db.close()

    open_sessions = 0
    seen_args: list[tuple[ExecutionContext, dict[str, Any], int]] = []

    class _TrackingSession:
        def __init__(self, inner) -> None:
            self._inner = inner

        def __getattr__(self, name: str):
            return getattr(self._inner, name)

        def close(self) -> None:
            nonlocal open_sessions
            open_sessions -= 1
            self._inner.close()

    def tracking_factory():
        nonlocal open_sessions
        open_sessions += 1
        return _TrackingSession(test_db())

    def fake_handler(ctx: ExecutionContext, cfg: dict[str, Any]) -> ExecutionResult:
        seen_args.append((ctx, cfg, open_sessions))
        return ExecutionResult(message="Analytics loaded.", data={"ok": True})

    registry = ActionExecutorRegistry()
    registry.register(_StubExecutor("read_business_data", fake_handler))

    summary = run_pending_executions(
        session_factory=tracking_factory,
        registry=registry,
        worker_id="runner-test",
        now_provider=lambda: now,
    )

    assert open_sessions == 0
    assert len(seen_args) == 1
    ctx, cfg, sessions_open_during_execute = seen_args[0]
    assert sessions_open_during_execute == 0
    assert ctx.execution_id == execution_id
    assert ctx.organization_id == seed_base["org_id"]
    assert ctx.workflow_id == seed_base["workflow_id"]
    assert ctx.attempt_number == 1
    assert cfg == VALID_READ_CONFIG

    assert summary.claimed_count == 1
    assert summary.completed_count == 1
    assert summary.failed_count == 0

    verify = test_db()
    try:
        row = verify.get(AutomationExecution, execution_id)
        assert row.status == "completed"
        assert row.output_data == {"ok": True}
        assert row.error_message is None
        assert row.locked_at is None
        assert row.locked_by is None
        assert row.completed_at is not None
        logs = _logs_for(verify, execution_id)
        assert [log.step_name for log in logs] == ["execution", "read_business_data"]
    finally:
        verify.close()


def test_run_pending_executions_handles_invalid_result_missing_executor_and_unexpected_error(
    test_db,
    seed_base,
):
    now = datetime(2026, 12, 29, 12, 0, tzinfo=UTC)
    db = test_db()
    try:
        e_invalid = _create_execution(db, seed_base)
        e_missing = _create_execution(
            db,
            seed_base,
            requires_approval=True,
            risk_level="high",
            approved_by=seed_base["approver_id"],
            approved_at=now,
            action_snapshot=VALID_NOTIFY_CONFIG.copy(),
        )
        e_boom = _create_execution(db, seed_base)
        ids = (e_invalid.id, e_missing.id, e_boom.id)
    finally:
        db.close()

    call_count = 0

    def handler(ctx, cfg):
        nonlocal call_count
        call_count += 1
        if ctx.execution_id == ids[0]:
            return "not-an-execution-result"
        raise RuntimeError("secret password=xyz stack trace")

    registry = ActionExecutorRegistry()
    registry.register(_StubExecutor("read_business_data", handler))

    summary = run_pending_executions(
        session_factory=test_db,
        registry=registry,
        worker_id="runner-err",
        now_provider=lambda: now,
    )

    assert summary.claimed_count == 3
    assert summary.failed_count == 3
    assert call_count == 2

    verify = test_db()
    try:
        r_invalid = verify.get(AutomationExecution, ids[0])
        assert r_invalid.status == "failed"
        assert _logs_for(verify, ids[0])[-1].details["error_code"] == "invalid_executor_result"

        r_missing = verify.get(AutomationExecution, ids[1])
        assert r_missing.status == "failed"
        assert _logs_for(verify, ids[1])[-1].details["error_code"] == "unsupported_action"

        r_boom = verify.get(AutomationExecution, ids[2])
        assert r_boom.status == "failed"
        assert r_boom.error_message == "Unexpected automation execution failure."
        assert "secret" not in r_boom.error_message
        assert "password" not in r_boom.error_message
    finally:
        verify.close()


# --- Retry, Ownership & Atomicity ---


def test_retry_progression_and_exhaustion_with_exponential_backoff(test_db, seed_base):
    base_time = datetime(2026, 12, 29, 12, 0, tzinfo=UTC)
    db = test_db()
    try:
        execution = _create_execution(db, seed_base, max_attempts=3)
        exec_id = execution.id
    finally:
        db.close()

    registry = ActionExecutorRegistry()
    registry.register(
        _StubExecutor(
            "read_business_data",
            lambda ctx, cfg: (_ for _ in ()).throw(
                RetryableExecutionError("Temporary failure.", code="transient_db")
            ),
        )
    )

    # Attempt 1 -> pending (+30s)
    t1 = base_time
    s1 = run_pending_executions(
        session_factory=test_db,
        registry=registry,
        worker_id="w1",
        now_provider=lambda: t1,
    )
    assert s1.retried_count == 1
    db = test_db()
    r1 = db.get(AutomationExecution, exec_id)
    assert r1.status == "pending"
    assert r1.attempt_count == 1
    assert r1.completed_at is None
    assert r1.locked_at is None and r1.locked_by is None
    assert r1.next_retry_at.replace(tzinfo=UTC) == t1 + timedelta(seconds=30)
    db.close()

    # Attempt 2 -> pending (+60s)
    t2 = t1 + timedelta(seconds=31)
    s2 = run_pending_executions(
        session_factory=test_db,
        registry=registry,
        worker_id="w1",
        now_provider=lambda: t2,
    )
    assert s2.retried_count == 1
    db = test_db()
    r2 = db.get(AutomationExecution, exec_id)
    assert r2.status == "pending"
    assert r2.attempt_count == 2
    assert r2.next_retry_at.replace(tzinfo=UTC) == t2 + timedelta(seconds=60)
    db.close()

    # Attempt 3 -> terminal failed
    t3 = t2 + timedelta(seconds=61)
    s3 = run_pending_executions(
        session_factory=test_db,
        registry=registry,
        worker_id="w1",
        now_provider=lambda: t3,
    )
    assert s3.failed_count == 1
    db = test_db()
    r3 = db.get(AutomationExecution, exec_id)
    assert r3.status == "failed"
    assert r3.attempt_count == 3
    assert r3.completed_at is not None
    assert r3.locked_at is None and r3.locked_by is None
    db.close()


def test_permanent_error_fails_immediately_and_updates_timestamp(test_db, seed_base):
    t_claim = datetime(2026, 12, 29, 12, 0, tzinfo=UTC)
    t_finish = datetime(2026, 12, 29, 12, 0, 10, tzinfo=UTC)

    db = test_db()
    try:
        execution = _create_execution(db, seed_base)
        claimed = claim_pending_executions(db, worker_id="w1", now=t_claim)[0]

        result = persist_execution_outcome(
            db,
            claimed=claimed,
            worker_id="w1",
            outcome=PermanentExecutionError("Permanent failure.", code="bad_input"),
            now=t_finish,
        )
        assert result == "failed"

        reloaded = db.get(AutomationExecution, execution.id)
        assert reloaded.status == "failed"
        assert reloaded.updated_at.replace(tzinfo=UTC) == t_finish
        assert reloaded.locked_by is None and reloaded.locked_at is None
    finally:
        db.close()


def test_ownership_loss_blocks_stale_worker_persist_and_log(test_db, seed_base):
    now = datetime(2026, 12, 29, 12, 0, tzinfo=UTC)
    db = test_db()
    try:
        execution = _create_execution(db, seed_base)
        claimed = claim_pending_executions(db, worker_id="worker-old", now=now)[0]

        # Simulate newer worker taking ownership.
        execution.locked_by = "worker-new"
        db.commit()

        outcome = persist_execution_outcome(
            db,
            claimed=claimed,
            worker_id="worker-old",
            outcome=ExecutionResult(message="Should not overwrite."),
            now=now + timedelta(seconds=5),
        )
        assert outcome == "ownership_lost"

        reloaded = db.get(AutomationExecution, execution.id)
        assert reloaded.status == "running"
        assert reloaded.locked_by == "worker-new"
        # Only the initial 'execution' started log exists; no false completion log.
        assert len(_logs_for(db, execution.id)) == 1
    finally:
        db.close()


def test_atomic_rollback_when_audit_log_insert_fails(test_db, seed_base, monkeypatch):
    now = datetime(2026, 12, 29, 12, 0, tzinfo=UTC)
    db = test_db()
    try:
        execution = _create_execution(db, seed_base)
        claimed = claim_pending_executions(db, worker_id="w1", now=now)[0]
        exec_id = execution.id

        def failing_add(obj):
            raise RuntimeError("Simulated log insert failure")

        monkeypatch.setattr(db, "add", failing_add)

        with pytest.raises(RuntimeError, match="Simulated log insert failure"):
            persist_execution_outcome(
                db,
                claimed=claimed,
                worker_id="w1",
                outcome=ExecutionResult(message="Completed."),
                now=now + timedelta(seconds=2),
            )
    finally:
        db.close()

    verify = test_db()
    try:
        reloaded = verify.get(AutomationExecution, exec_id)
        assert reloaded.status == "running"
        assert reloaded.locked_by == "w1"
        assert reloaded.output_data is None
        assert len(_logs_for(verify, exec_id)) == 1
    finally:
        verify.close()


# --- Stale recovery ---


def test_recover_stale_executions_requeues_exhausts_and_leaves_fresh(test_db, seed_base):
    now = datetime(2026, 12, 29, 12, 10, tzinfo=UTC)
    stale_time = now - timedelta(seconds=200)
    fresh_time = now - timedelta(seconds=30)

    db = test_db()
    try:
        requeue_row = _create_execution(
            db,
            seed_base,
            status="running",
            attempt_count=1,
            max_attempts=3,
            locked_at=stale_time,
            locked_by="dead-worker-1",
        )
        exhaust_row = _create_execution(
            db,
            seed_base,
            status="running",
            attempt_count=3,
            max_attempts=3,
            locked_at=stale_time,
            locked_by="dead-worker-2",
        )
        fresh_row = _create_execution(
            db,
            seed_base,
            status="running",
            attempt_count=1,
            max_attempts=3,
            locked_at=fresh_time,
            locked_by="live-worker",
        )

        recovered = recover_stale_executions(db, now=now, lease_timeout_seconds=180)
        assert recovered == 2

        r_requeue = db.get(AutomationExecution, requeue_row.id)
        assert r_requeue.status == "pending"
        assert r_requeue.locked_at is None and r_requeue.locked_by is None
        assert r_requeue.next_retry_at.replace(tzinfo=UTC) == now + timedelta(seconds=30)
        assert r_requeue.updated_at.replace(tzinfo=UTC) == now
        assert _logs_for(db, requeue_row.id)[0].log_level == "warning"

        r_exhaust = db.get(AutomationExecution, exhaust_row.id)
        assert r_exhaust.status == "failed"
        assert r_exhaust.completed_at is not None
        assert r_exhaust.locked_at is None and r_exhaust.locked_by is None
        assert _logs_for(db, exhaust_row.id)[0].log_level == "error"

        r_fresh = db.get(AutomationExecution, fresh_row.id)
        assert r_fresh.status == "running"
        assert r_fresh.locked_by == "live-worker"
    finally:
        db.close()


def test_recover_stale_skips_row_if_lock_owner_changed(test_db, seed_base):
    now = datetime(2026, 12, 29, 12, 10, tzinfo=UTC)
    stale_time = now - timedelta(seconds=200)

    db = test_db()
    try:
        stale_row = _create_execution(
            db,
            seed_base,
            status="running",
            attempt_count=1,
            max_attempts=3,
            locked_at=stale_time,
            locked_by="old-worker",
        )
        stale_id = stale_row.id

        # Simulate lock owner changing between candidate SELECT and conditional UPDATE.
        original_execute = db.execute

        def race_execute(statement, *args, **kwargs):
            stmt_text = str(statement)
            if stmt_text.startswith("UPDATE automation_executions"):
                other = test_db()
                try:
                    target = other.get(AutomationExecution, stale_id)
                    target.locked_by = "newer-worker"
                    target.locked_at = now
                    other.commit()
                finally:
                    other.close()
            return original_execute(statement, *args, **kwargs)

        db.execute = race_execute  # type: ignore[method-assign]
        recovered = recover_stale_executions(db, now=now, lease_timeout_seconds=180)
        assert recovered == 0
    finally:
        db.close()

    verify = test_db()
    try:
        reloaded = verify.get(AutomationExecution, stale_id)
        assert reloaded.status == "running"
        assert reloaded.locked_by == "newer-worker"
        assert _logs_for(verify, stale_id) == []
    finally:
        verify.close()


def test_claim_uses_unique_candidate_without_reusing_stale_id(test_db, seed_base):
    now = datetime(2026, 12, 29, 12, 0, tzinfo=UTC)
    db = test_db()
    try:
        row = _create_execution(db, seed_base)
        claimed = claim_pending_executions(db, worker_id="w1", now=now)
        assert len(claimed) == 1
        assert claimed[0].id == row.id
        assert claim_pending_executions(db, worker_id="w2", now=now) == []
    finally:
        db.close()


def test_run_pending_executions_validates_inputs(test_db):
    with pytest.raises(TypeError, match="session_factory"):
        run_pending_executions(session_factory="bad")  # type: ignore[arg-type]

    with pytest.raises(ValueError, match="retry_max_seconds"):
        run_pending_executions(
            session_factory=test_db,
            retry_base_seconds=120,
            retry_max_seconds=30,
        )

    with pytest.raises(ValueError, match="batch_size"):
        run_pending_executions(session_factory=test_db, batch_size=0)

    with pytest.raises(ValueError, match="worker_id"):
        run_pending_executions(session_factory=test_db, worker_id="   ")

    with pytest.raises(ValueError, match="worker_id"):
        run_pending_executions(session_factory=test_db, worker_id="x" * (MAX_WORKER_ID_LENGTH + 1))

    with pytest.raises(ValueError, match="timezone-aware"):
        run_pending_executions(
            session_factory=test_db,
            now_provider=lambda: datetime(2026, 12, 29, 12, 0),
        )

    with pytest.raises(ValueError, match="recovery_batch_size"):
        run_pending_executions(session_factory=test_db, recovery_batch_size=0)

    with pytest.raises(TypeError, match="should_stop"):
        run_pending_executions(session_factory=test_db, should_stop="bad")  # type: ignore[arg-type]


def test_recover_stale_executions_respects_batch_size_and_deterministic_order(test_db, seed_base):
    now = datetime(2026, 12, 29, 12, 10, tzinfo=UTC)
    db = test_db()
    try:
        oldest = _create_execution(
            db,
            seed_base,
            status="running",
            attempt_count=1,
            max_attempts=3,
            locked_at=now - timedelta(seconds=300),
            locked_by="dead-1",
        )
        tied_a = _create_execution(
            db,
            seed_base,
            status="running",
            attempt_count=1,
            max_attempts=3,
            locked_at=now - timedelta(seconds=250),
            locked_by="dead-2",
        )
        tied_b = _create_execution(
            db,
            seed_base,
            status="running",
            attempt_count=3,
            max_attempts=3,
            locked_at=now - timedelta(seconds=250),
            locked_by="dead-3",
        )
        newest = _create_execution(
            db,
            seed_base,
            status="running",
            attempt_count=3,
            max_attempts=3,
            locked_at=now - timedelta(seconds=200),
            locked_by="dead-4",
        )

        # Deterministic tie-break order: locked_at ASC, id ASC.
        tied_first, tied_second = sorted([tied_a, tied_b], key=lambda row: row.id)

        assert recover_stale_executions(db, now=now, batch_size=2) == 2
        assert db.get(AutomationExecution, oldest.id).status != "running"
        assert db.get(AutomationExecution, tied_first.id).status != "running"
        assert db.get(AutomationExecution, tied_second.id).status == "running"
        assert db.get(AutomationExecution, newest.id).status == "running"

        assert recover_stale_executions(db, now=now, batch_size=2) == 2
        assert db.get(AutomationExecution, tied_second.id).status != "running"
        assert db.get(AutomationExecution, newest.id).status == "failed"
        assert db.get(AutomationExecution, newest.id).completed_at is not None

        assert recover_stale_executions(db, now=now, batch_size=2) == 0
    finally:
        db.close()


def test_recover_stale_executions_isolates_per_record_error_and_propagates_db_error(
    test_db,
    seed_base,
    caplog,
):
    now = datetime(2026, 12, 29, 12, 10, tzinfo=UTC)
    stale_time = now - timedelta(seconds=250)

    db = test_db()
    try:
        bad_row = _create_execution(
            db,
            seed_base,
            status="running",
            attempt_count=1,
            max_attempts=3,
            locked_at=stale_time - timedelta(seconds=10),
            locked_by="dead-bad",
        )
        good_row = _create_execution(
            db,
            seed_base,
            status="running",
            attempt_count=1,
            max_attempts=3,
            locked_at=stale_time,
            locked_by="dead-good",
        )

        # Part 1: non-DB error on first record is logged safely and skipped; second recovers.
        original_execute = db.execute
        failed_once = False

        def flaky_execute(statement, *args, **kwargs):
            nonlocal failed_once
            params = statement.compile().params if hasattr(statement, "compile") else {}
            if (
                not failed_once
                and str(statement).startswith("UPDATE automation_executions")
                and bad_row.id in params.values()
            ):
                failed_once = True
                raise RuntimeError("secret-record-detail")
            return original_execute(statement, *args, **kwargs)

        db.execute = flaky_execute  # type: ignore[method-assign]
        with caplog.at_level("WARNING", logger="app.services.automation_runner_service"):
            recovered = recover_stale_executions(db, now=now, batch_size=5)

        assert recovered == 1
        assert db.get(AutomationExecution, bad_row.id).status == "running"
        assert db.get(AutomationExecution, good_row.id).status == "pending"
        assert "RuntimeError" in caplog.text
        assert "secret-record-detail" not in caplog.text

        # Part 2: SQLAlchemyError propagates (never swallowed).
        def db_error_execute(statement, *args, **kwargs):
            if str(statement).startswith("UPDATE automation_executions"):
                raise OperationalError("UPDATE", {}, Exception("connection dropped"))
            return original_execute(statement, *args, **kwargs)

        db.execute = db_error_execute  # type: ignore[method-assign]
        with pytest.raises(OperationalError):
            recover_stale_executions(db, now=now, batch_size=5)

        # Part 3: commit failure propagates (never swallowed).
        db.execute = original_execute  # type: ignore[method-assign]
        original_commit = db.commit

        def failing_commit():
            raise RuntimeError("commit failed")

        db.commit = failing_commit  # type: ignore[method-assign]
        with pytest.raises(RuntimeError, match="commit failed"):
            recover_stale_executions(db, now=now, batch_size=5)
        db.commit = original_commit  # type: ignore[method-assign]
        assert db.get(AutomationExecution, bad_row.id).status == "running"
    finally:
        db.close()


def test_claim_pending_executions_isolates_per_record_error_and_propagates_db_error(
    test_db,
    seed_base,
    caplog,
):
    now = datetime(2026, 12, 29, 12, 0, tzinfo=UTC)
    db = test_db()
    try:
        bad_row = _create_execution(db, seed_base, created_at=now - timedelta(seconds=20))
        good_row = _create_execution(db, seed_base, created_at=now - timedelta(seconds=10))

        original_execute = db.execute
        failed_once = False

        def flaky_execute(statement, *args, **kwargs):
            nonlocal failed_once
            params = statement.compile().params if hasattr(statement, "compile") else {}
            if (
                not failed_once
                and str(statement).startswith("UPDATE automation_executions")
                and bad_row.id in params.values()
            ):
                failed_once = True
                raise RuntimeError("secret-claim-detail")
            return original_execute(statement, *args, **kwargs)

        db.execute = flaky_execute  # type: ignore[method-assign]
        with caplog.at_level("WARNING", logger="app.services.automation_runner_service"):
            claimed = claim_pending_executions(db, worker_id="w-iso", now=now, batch_size=5)

        assert [c.id for c in claimed] == [good_row.id]
        assert db.get(AutomationExecution, bad_row.id).status == "pending"
        assert db.get(AutomationExecution, good_row.id).status == "running"
        assert "RuntimeError" in caplog.text
        assert "secret-claim-detail" not in caplog.text

        # SQLAlchemyError propagates immediately instead of continuing on a failed session.
        def db_error_execute(statement, *args, **kwargs):
            if str(statement).startswith("UPDATE automation_executions"):
                raise OperationalError("UPDATE", {}, Exception("db lost"))
            return original_execute(statement, *args, **kwargs)

        db.execute = db_error_execute  # type: ignore[method-assign]
        with pytest.raises(OperationalError):
            claim_pending_executions(db, worker_id="w-err", now=now, batch_size=5)
    finally:
        db.close()


def test_run_pending_executions_stops_and_releases_unstarted_claims_during_shutdown(
    test_db,
    seed_base,
):
    now = datetime(2026, 12, 29, 12, 0, tzinfo=UTC)
    db = test_db()
    try:
        first = _create_execution(db, seed_base, created_at=now - timedelta(seconds=30))
        second = _create_execution(db, seed_base, created_at=now - timedelta(seconds=20))
        third = _create_execution(db, seed_base, created_at=now - timedelta(seconds=10))
        ids = (first.id, second.id, third.id)
    finally:
        db.close()

    stopping = False
    executed: list[Any] = []

    def handler(ctx, cfg):
        nonlocal stopping
        executed.append(ctx.execution_id)
        # Trigger shutdown while executing item 1 so item 1 completes & persists,
        # while items 2 and 3 are cleanly released without executing.
        stopping = True
        return ExecutionResult(message="Finished item 1.", data={"ok": True})

    registry = ActionExecutorRegistry()
    registry.register(_StubExecutor("read_business_data", handler))

    summary = run_pending_executions(
        session_factory=test_db,
        registry=registry,
        worker_id="w-drain",
        now_provider=lambda: now,
        should_stop=lambda: stopping,
        batch_size=5,
    )

    assert executed == [ids[0]]
    assert summary.claimed_count == 3
    assert summary.completed_count == 1
    assert summary.released_count == 2

    verify = test_db()
    try:
        row_1 = verify.get(AutomationExecution, ids[0])
        assert row_1.status == "completed"
        assert row_1.attempt_count == 1

        for released_id in ids[1:]:
            row = verify.get(AutomationExecution, released_id)
            assert row.status == "pending"
            assert row.attempt_count == 0
            assert row.locked_at is None
            assert row.locked_by is None
            logs = _logs_for(verify, released_id)
            assert logs[-1].step_name == "shutdown"
            assert logs[-1].details["reason"] == "graceful_shutdown"
    finally:
        verify.close()
