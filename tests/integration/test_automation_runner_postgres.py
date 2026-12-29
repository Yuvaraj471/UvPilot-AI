import os
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from sqlalchemy import create_engine, delete, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

import app.models  # noqa: F401
from app.models.automation_execution import AutomationExecution
from app.models.automation_execution_log import AutomationExecutionLog
from app.models.automation_workflow import AutomationWorkflow
from app.models.organization import Organization
from app.models.user import User
from app.services.automation_runner_service import (
    claim_pending_executions,
    generate_worker_id,
    recover_stale_executions,
)

EXPECTED_TEST_DB = "uvpilot_test_db"
EXPECTED_ALEMBIC_HEAD = "7c3e9a1b4f20"
VALID_READ_CONFIG = {"action": "read_business_data"}


def _require_isolated_test_database_url() -> str:
    """Validate TEST_DATABASE_URL points exclusively to uvpilot_test_db."""

    raw_url = os.environ.get("TEST_DATABASE_URL", "").strip()
    if not raw_url:
        pytest.skip("TEST_DATABASE_URL is not set; skipping live PostgreSQL integration tests.")

    parsed = make_url(raw_url)
    if parsed.get_backend_name() != "postgresql":
        pytest.fail("TEST_DATABASE_URL must use the postgresql backend.")

    if parsed.database != EXPECTED_TEST_DB:
        pytest.fail(
            f"Refusing to run PostgreSQL integration tests against database "
            f"{parsed.database!r}; expected {EXPECTED_TEST_DB!r}."
        )

    return raw_url


@pytest.fixture(scope="module")
def pg_engine():
    """Create a dedicated PostgreSQL engine after verifying database identity."""

    raw_url = _require_isolated_test_database_url()
    engine = create_engine(
        raw_url,
        pool_size=5,
        max_overflow=5,
        pool_pre_ping=True,
        echo=False,
    )
    try:
        with engine.connect() as conn:
            try:
                db_name, pg_version = conn.execute(
                    text("SELECT current_database(), version()")
                ).first()
                assert db_name == EXPECTED_TEST_DB, f"Unexpected database: {db_name!r}"
                assert "PostgreSQL 17" in pg_version, f"Unexpected PostgreSQL version: {pg_version}"

                revisions = [
                    r[0]
                    for r in conn.execute(
                        text("SELECT version_num FROM alembic_version")
                    ).fetchall()
                ]
                assert revisions == [
                    EXPECTED_ALEMBIC_HEAD
                ], f"Expected Alembic head {EXPECTED_ALEMBIC_HEAD!r}, got {revisions!r}"
            finally:
                conn.rollback()

        yield engine
    finally:
        engine.dispose()


@pytest.fixture
def pg_seed(pg_engine):
    """Seed unique org/user/workflow records and clean up only created IDs."""

    suffix = uuid4().hex
    org_id: UUID | None = None
    user_id: UUID | None = None
    workflow_id: UUID | None = None

    with Session(pg_engine) as session:
        org = Organization(
            name=f"PG Concurrency Org {suffix[:8]}",
            email=f"pg-runner-{suffix}@example.com",
            is_active=True,
        )
        user = User(
            email=f"pg-owner-{suffix}@example.com",
            is_active=True,
            is_email_verified=True,
        )
        session.add_all([org, user])
        session.flush()

        workflow = AutomationWorkflow(
            organization_id=org.id,
            name=f"PG Concurrency Workflow {suffix[:8]}",
            trigger_type="manual",
            trigger_config={},
            workflow_config=VALID_READ_CONFIG.copy(),
            is_active=True,
            created_by=user.id,
        )
        session.add(workflow)
        session.commit()

        org_id = org.id
        user_id = user.id
        workflow_id = workflow.id

    try:
        yield {
            "org_id": org_id,
            "user_id": user_id,
            "workflow_id": workflow_id,
        }
    finally:
        # Delete only records created by this test (cascades workflows/executions/logs).
        with Session(pg_engine) as cleanup:
            if org_id is not None:
                cleanup.execute(delete(Organization).where(Organization.id == org_id))
            if user_id is not None:
                cleanup.execute(delete(User).where(User.id == user_id))
            cleanup.commit()

            # Verify no orphaned executions/logs remain for this test organization.
            remaining_execs = cleanup.scalar(
                select(AutomationExecution.id).where(AutomationExecution.organization_id == org_id)
            )
            remaining_logs = cleanup.scalar(
                select(AutomationExecutionLog.id).where(
                    AutomationExecutionLog.organization_id == org_id
                )
            )
            assert remaining_execs is None
            assert remaining_logs is None


def _create_pending_executions(pg_engine, seed, count: int) -> list[UUID]:
    with Session(pg_engine) as session:
        rows = [
            AutomationExecution(
                organization_id=seed["org_id"],
                workflow_id=seed["workflow_id"],
                requested_by=seed["user_id"],
                status="pending",
                risk_level="low",
                requires_approval=False,
                action_snapshot=VALID_READ_CONFIG.copy(),
                input_data={"index": idx},
                attempt_count=0,
                max_attempts=3,
            )
            for idx in range(count)
        ]
        session.add_all(rows)
        session.commit()
        return [row.id for row in rows]


def test_postgres_single_execution_claimed_by_exactly_one_worker(pg_engine, pg_seed):
    [execution_id] = _create_pending_executions(pg_engine, pg_seed, count=1)
    now = datetime.now(UTC)
    barrier = threading.Barrier(2)
    worker_ids = [generate_worker_id(), generate_worker_id()]

    def run_worker(worker_id: str) -> tuple[str, int, list[UUID]]:
        conn = pg_engine.connect()
        session = Session(bind=conn)
        try:
            backend_pid = session.execute(text("SELECT pg_backend_pid()")).scalar_one()
            session.rollback()
            barrier.wait(timeout=10)
            claimed = claim_pending_executions(
                session,
                worker_id=worker_id,
                now=now,
                batch_size=5,
            )
            return worker_id, backend_pid, [item.id for item in claimed]
        finally:
            session.close()
            conn.close()

    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(run_worker, wid) for wid in worker_ids]
        results = [future.result(timeout=30) for future in futures]

    backend_pids = {pid for _, pid, _ in results}
    assert len(backend_pids) == 2

    all_claimed = [eid for _, _, ids in results for eid in ids]
    assert all_claimed == [execution_id]

    winners = [(wid, ids) for wid, _, ids in results if ids]
    losers = [(wid, ids) for wid, _, ids in results if not ids]
    assert len(winners) == 1
    assert len(losers) == 1
    winning_worker_id = winners[0][0]

    with Session(pg_engine) as verify:
        row = verify.get(AutomationExecution, execution_id)
        assert row is not None
        assert row.status == "running"
        assert row.attempt_count == 1
        assert row.locked_by == winning_worker_id
        assert row.locked_at is not None
        assert row.started_at is not None

        logs = list(
            verify.scalars(
                select(AutomationExecutionLog).where(
                    AutomationExecutionLog.execution_id == execution_id
                )
            ).all()
        )
        assert len(logs) == 1
        assert logs[0].step_name == "execution"
        assert logs[0].log_level == "info"

    claims_summary = {wid: len(ids) for wid, _, ids in results}
    print(
        f"SINGLE_TEST: db={EXPECTED_TEST_DB} backend_pids={len(backend_pids)} "
        f"winner={winning_worker_id} claims={claims_summary}"
    )


def test_postgres_multiple_executions_claimed_without_duplicates_or_loss(pg_engine, pg_seed):
    total_executions = 12
    seeded_ids = _create_pending_executions(pg_engine, pg_seed, count=total_executions)
    seeded_set = set(seeded_ids)
    now = datetime.now(UTC)
    barrier = threading.Barrier(2)
    worker_ids = [generate_worker_id(), generate_worker_id()]

    def run_worker(worker_id: str) -> tuple[str, int, list[UUID]]:
        conn = pg_engine.connect()
        session = Session(bind=conn)
        claimed_ids: list[UUID] = []
        try:
            backend_pid = session.execute(text("SELECT pg_backend_pid()")).scalar_one()
            session.rollback()
            barrier.wait(timeout=10)
            while True:
                batch = claim_pending_executions(
                    session,
                    worker_id=worker_id,
                    now=now,
                    batch_size=3,
                )
                if not batch:
                    break
                claimed_ids.extend(item.id for item in batch)
            return worker_id, backend_pid, claimed_ids
        finally:
            session.close()
            conn.close()

    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(run_worker, wid) for wid in worker_ids]
        results = [future.result(timeout=30) for future in futures]

    backend_pids = {pid for _, pid, _ in results}
    assert len(backend_pids) == 2

    worker_map = {wid: ids for wid, _, ids in results}
    combined = [eid for _, _, ids in results for eid in ids]
    assert len(combined) == total_executions
    assert len(set(combined)) == total_executions
    assert set(combined) == seeded_set

    w1_ids = set(results[0][2])
    w2_ids = set(results[1][2])
    assert w1_ids.isdisjoint(w2_ids)

    with Session(pg_engine) as verify:
        rows = list(
            verify.scalars(
                select(AutomationExecution).where(AutomationExecution.id.in_(seeded_ids))
            ).all()
        )
        assert len(rows) == total_executions
        for row in rows:
            assert row.status == "running"
            assert row.attempt_count == 1
            assert row.locked_by in worker_map
            assert row.id in worker_map[row.locked_by]
            assert row.locked_at is not None

            logs = list(
                verify.scalars(
                    select(AutomationExecutionLog).where(
                        AutomationExecutionLog.execution_id == row.id
                    )
                ).all()
            )
            assert len(logs) == 1
            assert logs[0].step_name == "execution"
            assert logs[0].log_level == "info"

    claims_summary = {wid: len(ids) for wid, ids in worker_map.items()}
    print(f"MULTI_TEST: db={EXPECTED_TEST_DB} backend_pids={len(backend_pids)} {claims_summary}")


def _create_running_executions(
    pg_engine,
    seed,
    specs: list[dict],
) -> list[UUID]:
    """Seed running executions with explicit lock and attempt metadata."""

    with Session(pg_engine) as session:
        rows = [
            AutomationExecution(
                organization_id=seed["org_id"],
                workflow_id=seed["workflow_id"],
                requested_by=seed["user_id"],
                status="running",
                risk_level="low",
                requires_approval=False,
                action_snapshot=VALID_READ_CONFIG.copy(),
                input_data={"index": idx},
                attempt_count=spec["attempt_count"],
                max_attempts=spec["max_attempts"],
                locked_at=spec["locked_at"],
                locked_by=spec["locked_by"],
                started_at=spec["locked_at"],
                updated_at=spec["locked_at"],
            )
            for idx, spec in enumerate(specs)
        ]
        session.add_all(rows)
        session.commit()
        return [row.id for row in rows]


def test_postgres_single_stale_execution_recovered_by_exactly_one_worker(pg_engine, pg_seed):
    now = datetime.now(UTC)
    stale_locked_at = now - timedelta(seconds=200)
    [execution_id] = _create_running_executions(
        pg_engine,
        pg_seed,
        [
            {
                "attempt_count": 1,
                "max_attempts": 3,
                "locked_at": stale_locked_at,
                "locked_by": "dead-worker-single",
            }
        ],
    )
    barrier = threading.Barrier(2)

    def run_recovery(label: str) -> tuple[str, int, int]:
        conn = pg_engine.connect()
        session = Session(bind=conn)
        try:
            backend_pid = session.execute(text("SELECT pg_backend_pid()")).scalar_one()
            session.rollback()
            barrier.wait(timeout=10)
            recovered = recover_stale_executions(
                session,
                now=now,
                lease_timeout_seconds=180,
                retry_base_seconds=30,
                retry_max_seconds=900,
            )
            return label, backend_pid, recovered
        finally:
            session.close()
            conn.close()

    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(run_recovery, label) for label in ("recovery-w1", "recovery-w2")]
        results = [future.result(timeout=30) for future in futures]

    backend_pids = {pid for _, pid, _ in results}
    assert len(backend_pids) == 2

    recovered_counts = [count for _, _, count in results]
    assert sum(recovered_counts) == 1
    assert sorted(recovered_counts) == [0, 1]

    with Session(pg_engine) as verify:
        row = verify.get(AutomationExecution, execution_id)
        assert row is not None
        assert row.status == "pending"
        assert row.attempt_count == 1
        assert row.locked_at is None
        assert row.locked_by is None
        assert row.completed_at is None
        assert row.next_retry_at is not None
        assert row.next_retry_at.astimezone(UTC) == now + timedelta(seconds=30)
        assert row.updated_at.astimezone(UTC) == now
        assert row.error_message == "Execution lease expired and was requeued for retry."

        logs = list(
            verify.scalars(
                select(AutomationExecutionLog).where(
                    AutomationExecutionLog.execution_id == execution_id
                )
            ).all()
        )
        assert len(logs) == 1
        assert logs[0].step_name == "recovery"
        assert logs[0].log_level == "warning"
        assert logs[0].details["attempt_number"] == 1
        assert logs[0].details["max_attempts"] == 3
        assert logs[0].details["retry_delay_seconds"] == 30
        assert logs[0].details["reason"] == "lease_expired"

    counts_summary = {label: count for label, _, count in results}
    print(
        f"RECOVERY_SINGLE: db={EXPECTED_TEST_DB} backend_pids={len(backend_pids)} "
        f"pids={sorted(backend_pids)} counts={counts_summary}"
    )


def test_postgres_multiple_stale_executions_recovered_without_duplicates(pg_engine, pg_seed):
    now = datetime.now(UTC)
    specs = []
    expected_by_index: list[tuple[str, int, int | None, str, str]] = []
    # 4 rows attempt 1 -> pending (+30s), 4 rows attempt 2 -> pending (+60s),
    # 4 rows attempt 3 -> failed (exhausted).
    for idx in range(12):
        stale_locked_at = now - timedelta(seconds=200 + idx)
        if idx < 4:
            specs.append(
                {
                    "attempt_count": 1,
                    "max_attempts": 3,
                    "locked_at": stale_locked_at,
                    "locked_by": f"dead-worker-{idx}",
                }
            )
            expected_by_index.append(("pending", 1, 30, "warning", "lease_expired"))
        elif idx < 8:
            specs.append(
                {
                    "attempt_count": 2,
                    "max_attempts": 3,
                    "locked_at": stale_locked_at,
                    "locked_by": f"dead-worker-{idx}",
                }
            )
            expected_by_index.append(("pending", 2, 60, "warning", "lease_expired"))
        else:
            specs.append(
                {
                    "attempt_count": 3,
                    "max_attempts": 3,
                    "locked_at": stale_locked_at,
                    "locked_by": f"dead-worker-{idx}",
                }
            )
            expected_by_index.append(("failed", 3, None, "error", "lease_expired_exhausted"))

    seeded_ids = _create_running_executions(pg_engine, pg_seed, specs)
    barrier = threading.Barrier(2)

    def run_recovery(label: str) -> tuple[str, int, int]:
        conn = pg_engine.connect()
        session = Session(bind=conn)
        try:
            backend_pid = session.execute(text("SELECT pg_backend_pid()")).scalar_one()
            session.rollback()
            barrier.wait(timeout=10)
            recovered = recover_stale_executions(
                session,
                now=now,
                lease_timeout_seconds=180,
                retry_base_seconds=30,
                retry_max_seconds=900,
            )
            return label, backend_pid, recovered
        finally:
            session.close()
            conn.close()

    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(run_recovery, label) for label in ("recovery-w1", "recovery-w2")]
        results = [future.result(timeout=30) for future in futures]

    backend_pids = {pid for _, pid, _ in results}
    assert len(backend_pids) == 2

    recovered_counts = [count for _, _, count in results]
    assert sum(recovered_counts) == len(seeded_ids)

    with Session(pg_engine) as verify:
        for exec_id, expected in zip(seeded_ids, expected_by_index, strict=True):
            exp_status, exp_attempts, exp_delay, exp_level, exp_reason = expected
            row = verify.get(AutomationExecution, exec_id)
            assert row is not None
            assert row.status == exp_status
            assert row.attempt_count == exp_attempts
            assert row.locked_at is None
            assert row.locked_by is None
            assert row.updated_at.astimezone(UTC) == now

            if exp_status == "pending":
                assert row.completed_at is None
                assert row.next_retry_at is not None
                assert row.next_retry_at.astimezone(UTC) == now + timedelta(seconds=exp_delay)
                assert row.error_message == "Execution lease expired and was requeued for retry."
            else:
                assert row.completed_at is not None
                assert row.completed_at.astimezone(UTC) == now
                assert row.next_retry_at is None
                assert row.error_message == "Execution lease expired after maximum attempts."

            logs = list(
                verify.scalars(
                    select(AutomationExecutionLog).where(
                        AutomationExecutionLog.execution_id == exec_id
                    )
                ).all()
            )
            assert len(logs) == 1
            assert logs[0].step_name == "recovery"
            assert logs[0].log_level == exp_level
            assert logs[0].details["attempt_number"] == exp_attempts
            assert logs[0].details["max_attempts"] == 3
            assert logs[0].details["reason"] == exp_reason

    counts_summary = {label: count for label, _, count in results}
    print(
        f"RECOVERY_MULTI: db={EXPECTED_TEST_DB} backend_pids={len(backend_pids)} "
        f"pids={sorted(backend_pids)} counts={counts_summary}"
    )


def test_postgres_fresh_running_execution_is_not_recovered(pg_engine, pg_seed):
    now = datetime.now(UTC)
    fresh_locked_at = now - timedelta(seconds=30)
    [execution_id] = _create_running_executions(
        pg_engine,
        pg_seed,
        [
            {
                "attempt_count": 1,
                "max_attempts": 3,
                "locked_at": fresh_locked_at,
                "locked_by": "live-worker",
            }
        ],
    )

    conn = pg_engine.connect()
    session = Session(bind=conn)
    try:
        recovered = recover_stale_executions(
            session,
            now=now,
            lease_timeout_seconds=180,
            retry_base_seconds=30,
            retry_max_seconds=900,
        )
    finally:
        session.close()
        conn.close()

    assert recovered == 0

    with Session(pg_engine) as verify:
        row = verify.get(AutomationExecution, execution_id)
        assert row is not None
        assert row.status == "running"
        assert row.attempt_count == 1
        assert row.locked_by == "live-worker"
        assert row.locked_at is not None
        assert row.locked_at.astimezone(UTC) == fresh_locked_at
        assert row.next_retry_at is None
        assert row.completed_at is None
        assert row.error_message is None
        assert row.updated_at.astimezone(UTC) == fresh_locked_at

        logs = list(
            verify.scalars(
                select(AutomationExecutionLog).where(
                    AutomationExecutionLog.execution_id == execution_id
                )
            ).all()
        )
        assert logs == []

    print(f"RECOVERY_FRESH: db={EXPECTED_TEST_DB} recovered={recovered} status=running")
