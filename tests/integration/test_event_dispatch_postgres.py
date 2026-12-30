import os
import threading
from concurrent.futures import ThreadPoolExecutor
from uuid import UUID, uuid4

import pytest
from sqlalchemy import create_engine, delete, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

import app.models  # noqa: F401
from app.models.automation_execution import AutomationExecution
from app.models.automation_workflow import AutomationWorkflow
from app.models.lead import Lead
from app.models.organization import Organization
from app.models.organization_membership import OrganizationMembership
from app.models.user import User
from app.schemas.business_event import BusinessEvent
from app.schemas.lead import LeadCreate
from app.services import lead_service
from app.services.event_trigger_service import dispatch_business_event

EXPECTED_TEST_DB = "uvpilot_test_db"
EXPECTED_ALEMBIC_HEAD = "8d4f2a9c1e30"
READ_CONFIG = {"action": "read_business_data"}


def _require_isolated_test_database_url() -> str:
    raw_url = os.environ.get("TEST_DATABASE_URL", "").strip()
    if not raw_url:
        pytest.skip("TEST_DATABASE_URL is not set; skipping live PostgreSQL event tests.")

    parsed = make_url(raw_url)
    if parsed.get_backend_name() != "postgresql":
        pytest.fail("TEST_DATABASE_URL must use the postgresql backend.")
    if parsed.database != EXPECTED_TEST_DB:
        pytest.fail(
            f"Refusing to run PostgreSQL event tests against {parsed.database!r}; "
            f"expected {EXPECTED_TEST_DB!r}."
        )
    return raw_url


@pytest.fixture(scope="module")
def pg_engine():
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
                db_name = conn.execute(text("SELECT current_database()")).scalar_one()
                assert db_name == EXPECTED_TEST_DB
                revisions = list(
                    conn.execute(text("SELECT version_num FROM alembic_version")).scalars().all()
                )
                assert revisions == [EXPECTED_ALEMBIC_HEAD]
            finally:
                conn.rollback()
        yield engine
    finally:
        engine.dispose()


@pytest.fixture
def event_seed(pg_engine):
    suffix = uuid4().hex
    org_a_id: UUID | None = None
    org_b_id: UUID | None = None
    user_a_id: UUID | None = None
    user_b_id: UUID | None = None

    with Session(pg_engine) as session:
        org_a = Organization(
            name=f"PG Event Org A {suffix[:8]}",
            email=f"pg-evt-a-{suffix}@example.com",
            is_active=True,
        )
        org_b = Organization(
            name=f"PG Event Org B {suffix[:8]}",
            email=f"pg-evt-b-{suffix}@example.com",
            is_active=True,
        )
        user_a = User(
            email=f"pg-evt-user-a-{suffix}@example.com",
            is_active=True,
            is_email_verified=True,
        )
        user_b = User(
            email=f"pg-evt-user-b-{suffix}@example.com",
            is_active=True,
            is_email_verified=True,
        )
        session.add_all([org_a, org_b, user_a, user_b])
        session.flush()
        session.add_all(
            [
                OrganizationMembership(
                    organization_id=org_a.id,
                    user_id=user_a.id,
                    role="owner",
                    is_active=True,
                ),
                OrganizationMembership(
                    organization_id=org_b.id,
                    user_id=user_b.id,
                    role="owner",
                    is_active=True,
                ),
            ]
        )
        wf_a1 = AutomationWorkflow(
            organization_id=org_a.id,
            created_by=user_a.id,
            name=f"PG Event WF A1 {suffix[:8]}",
            trigger_type="event",
            trigger_config={"event": "lead.created"},
            workflow_config=READ_CONFIG.copy(),
            is_active=True,
        )
        wf_a2 = AutomationWorkflow(
            organization_id=org_a.id,
            created_by=user_a.id,
            name=f"PG Event WF A2 {suffix[:8]}",
            trigger_type="event",
            trigger_config={"event": "lead.created"},
            workflow_config=READ_CONFIG.copy(),
            is_active=True,
        )
        wf_b1 = AutomationWorkflow(
            organization_id=org_b.id,
            created_by=user_b.id,
            name=f"PG Event WF B1 {suffix[:8]}",
            trigger_type="event",
            trigger_config={"event": "lead.created"},
            workflow_config=READ_CONFIG.copy(),
            is_active=True,
        )
        session.add_all([wf_a1, wf_a2, wf_b1])
        session.commit()

        org_a_id = org_a.id
        org_b_id = org_b.id
        user_a_id = user_a.id
        user_b_id = user_b.id
        wf_a1_id = wf_a1.id
        wf_a2_id = wf_a2.id
        wf_b1_id = wf_b1.id

    try:
        yield {
            "org_a_id": org_a_id,
            "org_b_id": org_b_id,
            "user_a_id": user_a_id,
            "user_b_id": user_b_id,
            "wf_a1_id": wf_a1_id,
            "wf_a2_id": wf_a2_id,
            "wf_b1_id": wf_b1_id,
        }
    finally:
        with Session(pg_engine) as cleanup:
            for oid in (org_a_id, org_b_id):
                if oid is not None:
                    cleanup.execute(delete(Organization).where(Organization.id == oid))
            for uid in (user_a_id, user_b_id):
                if uid is not None:
                    cleanup.execute(delete(User).where(User.id == uid))
            cleanup.commit()


def test_postgres_concurrent_duplicate_event_dispatch_creates_one_per_workflow(
    pg_engine,
    event_seed,
):
    event_id = f"lead.created:concurrent-{uuid4().hex}"
    event = BusinessEvent(
        event_id=event_id,
        event_type="lead.created",
        organization_id=event_seed["org_a_id"],
        payload={"lead_id": "concurrent-1", "status": "new"},
    )
    barrier = threading.Barrier(2)

    def dispatch_worker() -> tuple[int, int, int]:
        conn = pg_engine.connect()
        session = Session(bind=conn)
        try:
            pid = session.execute(text("SELECT pg_backend_pid()")).scalar_one()
            session.rollback()
            barrier.wait(timeout=10)
            created = dispatch_business_event(session, event, commit=True)
            # Verify session remains healthy after conflict handling.
            alive = session.execute(text("SELECT 1")).scalar_one()
            return pid, len(created), alive
        finally:
            session.close()
            conn.close()

    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(dispatch_worker) for _ in range(2)]
        results = [f.result(timeout=30) for f in futures]

    assert len({pid for pid, _, _ in results}) == 2
    assert all(alive == 1 for _, _, alive in results)
    # Exactly 2 executions total across the two Org A workflows (1 per workflow).
    assert sum(count for _, count, _ in results) == 2

    with Session(pg_engine) as verify:
        execs_a = list(
            verify.scalars(
                select(AutomationExecution).where(
                    AutomationExecution.organization_id == event_seed["org_a_id"],
                    AutomationExecution.trigger_event_id == event_id,
                )
            ).all()
        )
        assert len(execs_a) == 2
        assert {e.workflow_id for e in execs_a} == {
            event_seed["wf_a1_id"],
            event_seed["wf_a2_id"],
        }

        # Org B remains completely isolated.
        execs_b = list(
            verify.scalars(
                select(AutomationExecution).where(
                    AutomationExecution.organization_id == event_seed["org_b_id"],
                )
            ).all()
        )
        assert execs_b == []


def test_postgres_distinct_events_create_distinct_executions_and_commit_false_rollback(
    pg_engine,
    event_seed,
    monkeypatch,
):
    # Distinct event IDs each create their own execution rows per matching workflow.
    with Session(pg_engine) as session:
        for idx in (1, 2):
            ev = BusinessEvent(
                event_id=f"lead.created:distinct-{idx}-{uuid4().hex}",
                event_type="lead.created",
                organization_id=event_seed["org_a_id"],
                payload={"lead_id": f"d-{idx}", "status": "new"},
            )
            created = dispatch_business_event(session, ev, commit=False)
            assert len(created) == 2
        session.commit()

    with Session(pg_engine) as verify:
        assert (
            len(
                list(
                    verify.scalars(
                        select(AutomationExecution).where(
                            AutomationExecution.organization_id == event_seed["org_a_id"]
                        )
                    ).all()
                )
            )
            == 4
        )

    # Caller-owned rollback: failed outer transaction MUST NOT leave executions committed.
    with Session(pg_engine) as session:
        rollback_event = BusinessEvent(
            event_id=f"lead.created:rollback-{uuid4().hex}",
            event_type="lead.created",
            organization_id=event_seed["org_a_id"],
            payload={"lead_id": "rb", "status": "new"},
        )
        created = dispatch_business_event(session, rollback_event, commit=False)
        assert len(created) == 2
        session.rollback()

    with Session(pg_engine) as verify:
        assert (
            verify.scalar(
                select(AutomationExecution.id).where(
                    AutomationExecution.trigger_event_id == rollback_event.event_id
                )
            )
            is None
        )

    # Business service rollback atomically rolls back both Lead and queued executions.
    real_dispatch = lead_service.dispatch_business_event

    def dispatch_then_fail(db, ev, *, commit=True):
        assert commit is False
        real_dispatch(db, ev, commit=False)
        raise RuntimeError("Simulated outer failure after dispatch")

    monkeypatch.setattr(lead_service, "dispatch_business_event", dispatch_then_fail)
    with Session(pg_engine) as session:
        with pytest.raises(RuntimeError, match="Simulated outer failure"):
            lead_service.create_lead(
                session,
                event_seed["org_a_id"],
                event_seed["user_a_id"],
                LeadCreate(name="Should Rollback", email="rb@example.com"),
            )

    with Session(pg_engine) as verify:
        assert (
            verify.scalar(select(Lead.id).where(Lead.organization_id == event_seed["org_a_id"]))
            is None
        )
        assert (
            len(
                list(
                    verify.scalars(
                        select(AutomationExecution).where(
                            AutomationExecution.organization_id == event_seed["org_a_id"]
                        )
                    ).all()
                )
            )
            == 4
        )
