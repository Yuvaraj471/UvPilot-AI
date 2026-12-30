import time
from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.core.database import Base
from app.models.automation_execution import AutomationExecution
from app.models.automation_workflow import AutomationWorkflow
from app.models.lead import Lead
from app.models.organization import Organization
from app.models.organization_membership import OrganizationMembership
from app.models.user import User
from app.schemas.business_event import BusinessEvent
from app.schemas.client import ClientCreate
from app.schemas.invoice import InvoiceCreate, InvoiceItemCreate, InvoiceUpdate
from app.schemas.lead import LeadCreate
from app.schemas.payment import PaymentCreate
from app.schemas.project import ProjectCreate
from app.schemas.task import TaskCreate, TaskUpdate
from app.services import lead_service
from app.services.client_service import create_client
from app.services.event_trigger_service import dispatch_business_event
from app.services.invoice_service import create_invoice, send_invoice, update_invoice
from app.services.lead_service import convert_lead_to_client, create_lead
from app.services.payment_service import create_payment
from app.services.project_service import create_project
from app.services.task_service import create_task, update_task

READ_ACTION = {"action": "read_business_data"}
NOTIFY_ACTION = {
    "action": "send_notification",
    "recipient_type": "organization",
    "subject": "Event Triggered",
    "message": "An automation event occurred.",
}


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

    session_factory = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )
    Base.metadata.create_all(bind=engine)
    yield session_factory
    Base.metadata.drop_all(bind=engine)
    engine.dispose()


@pytest.fixture
def ctx(test_db):
    db = test_db()
    try:
        org_a = Organization(name="Org A", email="org-a@example.com", is_active=True)
        org_b = Organization(name="Org B", email="org-b@example.com", is_active=True)
        user_a = User(email="owner-a@example.com", is_active=True, is_email_verified=True)
        user_b = User(email="owner-b@example.com", is_active=True, is_email_verified=True)
        db.add_all([org_a, org_b, user_a, user_b])
        db.flush()
        db.add_all(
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
        db.commit()
        return {
            "org_a": org_a.id,
            "org_b": org_b.id,
            "user_a": user_a.id,
            "user_b": user_b.id,
        }
    finally:
        db.close()


def _add_workflow(
    db,
    org_id,
    user_id,
    name: str,
    *,
    trigger_type: str = "event",
    event_type: str | None = "lead.created",
    action_config: dict | None = None,
    is_active: bool = True,
    trigger_config: dict | None = None,
) -> AutomationWorkflow:
    wf = AutomationWorkflow(
        organization_id=org_id,
        created_by=user_id,
        name=name,
        trigger_type=trigger_type,
        trigger_config=(
            trigger_config
            if trigger_config is not None
            else ({"event": event_type} if trigger_type == "event" else {})
        ),
        workflow_config=action_config if action_config is not None else READ_ACTION.copy(),
        is_active=is_active,
    )
    db.add(wf)
    db.commit()
    db.refresh(wf)
    return wf


def _executions_for(db, org_id, workflow_id=None) -> list[AutomationExecution]:
    stmt = select(AutomationExecution).where(AutomationExecution.organization_id == org_id)
    if workflow_id is not None:
        stmt = stmt.where(AutomationExecution.workflow_id == workflow_id)
    return list(db.scalars(stmt.order_by(AutomationExecution.created_at.asc())).all())


def test_all_six_business_events_dispatch_end_to_end(test_db, ctx):
    db = test_db()
    try:
        event_names = (
            "lead.created",
            "client.created",
            "project.created",
            "task.completed",
            "invoice.created",
            "payment.received",
        )
        wfs = {
            name: _add_workflow(db, ctx["org_a"], ctx["user_a"], f"WF {name}", event_type=name)
            for name in event_names
        }
        # Also create inactive, Org B, manual, and scheduled workflows to verify filtering.
        wf_inactive = _add_workflow(
            db, ctx["org_a"], ctx["user_a"], "Inactive", event_type="lead.created", is_active=False
        )
        wf_org_b = _add_workflow(
            db, ctx["org_b"], ctx["user_b"], "Org B Lead", event_type="lead.created"
        )
        wf_manual = _add_workflow(db, ctx["org_a"], ctx["user_a"], "Manual", trigger_type="manual")
        wf_sched = _add_workflow(
            db,
            ctx["org_a"],
            ctx["user_a"],
            "Scheduled",
            trigger_type="scheduled",
            trigger_config={"frequency": "daily", "timezone": "UTC", "time": "09:00"},
        )

        # 1. lead.created
        lead = create_lead(
            db,
            ctx["org_a"],
            ctx["user_a"],
            LeadCreate(name="Alice Prospect", email="alice@example.com"),
        )
        # 2. client.created (direct creation + lead conversion)
        client = create_client(
            db,
            ctx["org_a"],
            ctx["user_a"],
            ClientCreate(name="Acme Corp", email="billing@example.com"),
        )
        converted_client = convert_lead_to_client(db, lead)
        # 3. project.created
        project = create_project(
            db,
            ctx["org_a"],
            ctx["user_a"],
            ProjectCreate(name="Website Revamp", client_id=client.id),
        )
        # 4. task.completed (only transition triggers)
        task = create_task(
            db,
            ctx["org_a"],
            ctx["user_a"],
            TaskCreate(project_id=project.id, title="Launch site"),
        )
        assert _executions_for(db, ctx["org_a"], wfs["task.completed"].id) == []
        update_task(db, task, TaskUpdate(status="completed"), ctx["org_a"])
        # 5. invoice.created (update/send must NOT emit invoice.created or payment.received)
        invoice = create_invoice(
            db,
            ctx["org_a"],
            ctx["user_a"],
            InvoiceCreate(
                client_id=client.id,
                issue_date=date(2026, 12, 1),
                due_date=date(2026, 12, 31),
                items=[
                    InvoiceItemCreate(
                        description="Retainer",
                        quantity=Decimal("1"),
                        unit_price=Decimal("5000.00"),
                    )
                ],
            ),
        )
        update_invoice(db, ctx["org_a"], invoice.id, InvoiceUpdate(notes="Updated note"))
        send_invoice(db, ctx["org_a"], invoice.id)
        assert _executions_for(db, ctx["org_a"], wfs["payment.received"].id) == []
        # 6. payment.received
        payment = create_payment(
            db,
            ctx["org_a"],
            ctx["user_a"],
            PaymentCreate(
                invoice_id=invoice.id,
                amount=Decimal("2500.00"),
                payment_date=date(2026, 12, 5),
                payment_method="upi",
            ),
        )

        lead_execs = _executions_for(db, ctx["org_a"], wfs["lead.created"].id)
        assert len(lead_execs) == 1
        assert lead_execs[0].trigger_event_id == f"lead.created:{lead.id}"
        assert lead_execs[0].input_data["payload"] == {"lead_id": str(lead.id), "status": "new"}
        assert "alice@example.com" not in str(lead_execs[0].input_data)

        client_execs = _executions_for(db, ctx["org_a"], wfs["client.created"].id)
        assert {e.trigger_event_id for e in client_execs} == {
            f"client.created:{client.id}",
            f"client.created:{converted_client.id}",
        }

        proj_execs = _executions_for(db, ctx["org_a"], wfs["project.created"].id)
        assert len(proj_execs) == 1
        assert proj_execs[0].trigger_event_id == f"project.created:{project.id}"

        task_execs = _executions_for(db, ctx["org_a"], wfs["task.completed"].id)
        assert len(task_execs) == 1
        assert task_execs[0].trigger_event_id.startswith(f"task.completed:{task.id}:")
        assert task_execs[0].input_data["payload"]["previous_status"] == "todo"

        inv_execs = _executions_for(db, ctx["org_a"], wfs["invoice.created"].id)
        assert len(inv_execs) == 1
        assert inv_execs[0].trigger_event_id == f"invoice.created:{invoice.id}"

        pay_execs = _executions_for(db, ctx["org_a"], wfs["payment.received"].id)
        assert len(pay_execs) == 1
        assert pay_execs[0].trigger_event_id == f"payment.received:{payment.id}"
        assert pay_execs[0].input_data["payload"]["invoice_status"] == "partially_paid"

        # Verify no cross-triggering, inactive, org B, manual, or scheduled executions.
        assert _executions_for(db, ctx["org_a"], wf_inactive.id) == []
        assert _executions_for(db, ctx["org_b"], wf_org_b.id) == []
        assert _executions_for(db, ctx["org_a"], wf_manual.id) == []
        assert _executions_for(db, ctx["org_a"], wf_sched.id) == []
    finally:
        db.close()


def test_task_completed_transition_and_reopen_cycle(test_db, ctx):
    db = test_db()
    try:
        wf = _add_workflow(
            db,
            ctx["org_a"],
            ctx["user_a"],
            "Task Done",
            event_type="task.completed",
        )
        project = create_project(
            db, ctx["org_a"], ctx["user_a"], ProjectCreate(name="Cycle Project")
        )
        task = create_task(
            db,
            ctx["org_a"],
            ctx["user_a"],
            TaskCreate(project_id=project.id, title="T1"),
        )

        # Unrelated updates do not trigger task.completed.
        update_task(db, task, TaskUpdate(title="T1 Updated", priority="high"), ctx["org_a"])
        update_task(db, task, TaskUpdate(status="in_progress"), ctx["org_a"])
        assert _executions_for(db, ctx["org_a"], wf.id) == []

        # First completion triggers once.
        update_task(db, task, TaskUpdate(status="completed"), ctx["org_a"])
        execs = _executions_for(db, ctx["org_a"], wf.id)
        assert len(execs) == 1
        first_event_id = execs[0].trigger_event_id

        # Updating an already completed task or repeating completed does NOT emit again.
        update_task(db, task, TaskUpdate(title="T1 Renamed"), ctx["org_a"])
        update_task(db, task, TaskUpdate(status="completed"), ctx["org_a"])
        assert len(_executions_for(db, ctx["org_a"], wf.id)) == 1

        # Reopening and completing again emits a distinct second event occurrence.
        update_task(db, task, TaskUpdate(status="todo"), ctx["org_a"])
        time.sleep(0.01)
        update_task(db, task, TaskUpdate(status="completed"), ctx["org_a"])
        execs_after = _executions_for(db, ctx["org_a"], wf.id)
        assert len(execs_after) == 2
        assert execs_after[1].trigger_event_id != first_event_id
    finally:
        db.close()


def test_event_dispatch_preserves_approval_policy_and_idempotency(test_db, ctx):
    db = test_db()
    try:
        wf_low = _add_workflow(
            db,
            ctx["org_a"],
            ctx["user_a"],
            "Low Risk",
            event_type="lead.created",
            action_config=READ_ACTION.copy(),
        )
        wf_high = _add_workflow(
            db,
            ctx["org_a"],
            ctx["user_a"],
            "High Risk Notify",
            event_type="lead.created",
            action_config=NOTIFY_ACTION.copy(),
        )

        event_obj = BusinessEvent(
            event_id="lead.created:fixed-id-1",
            event_type="lead.created",
            organization_id=ctx["org_a"],
            payload={"lead_id": "fixed-id-1", "status": "new"},
        )
        dispatch_business_event(db, event_obj)
        # Re-dispatching the exact same event is idempotent.
        dispatch_business_event(db, event_obj)

        low_execs = _executions_for(db, ctx["org_a"], wf_low.id)
        high_execs = _executions_for(db, ctx["org_a"], wf_high.id)
        assert len(low_execs) == 1
        assert low_execs[0].status == "pending"
        assert low_execs[0].requires_approval is False
        assert low_execs[0].risk_level == "low"

        assert len(high_execs) == 1
        assert high_execs[0].status == "awaiting_approval"
        assert high_execs[0].requires_approval is True
        assert high_execs[0].risk_level == "high"

        # A distinct event occurrence creates new executions.
        second_event = BusinessEvent(
            event_id="lead.created:fixed-id-2",
            event_type="lead.created",
            organization_id=ctx["org_a"],
            payload={"lead_id": "fixed-id-2", "status": "new"},
        )
        dispatch_business_event(db, second_event)
        assert len(_executions_for(db, ctx["org_a"], wf_low.id)) == 2
        assert len(_executions_for(db, ctx["org_a"], wf_high.id)) == 2
    finally:
        db.close()


def test_failed_business_operation_does_not_emit_event(test_db, ctx):
    db = test_db()
    try:
        wf_pay = _add_workflow(
            db, ctx["org_a"], ctx["user_a"], "Payment WF", event_type="payment.received"
        )
        client = create_client(db, ctx["org_a"], ctx["user_a"], ClientCreate(name="Pay Client"))
        invoice = create_invoice(
            db,
            ctx["org_a"],
            ctx["user_a"],
            InvoiceCreate(
                client_id=client.id,
                issue_date=date(2026, 12, 1),
                due_date=date(2026, 12, 31),
                items=[
                    InvoiceItemCreate(
                        description="Work",
                        quantity=Decimal("1"),
                        unit_price=Decimal("100.00"),
                    )
                ],
            ),
        )
        # Draft invoice payment must fail and emit zero events.
        with pytest.raises(ValueError, match="sent or partially paid"):
            create_payment(
                db,
                ctx["org_a"],
                ctx["user_a"],
                PaymentCreate(
                    invoice_id=invoice.id,
                    amount=Decimal("50.00"),
                    payment_date=date(2026, 12, 2),
                    payment_method="cash",
                ),
            )
        assert _executions_for(db, ctx["org_a"], wf_pay.id) == []

        send_invoice(db, ctx["org_a"], invoice.id)
        # Overpayment must fail and emit zero events.
        with pytest.raises(ValueError, match="exceeds"):
            create_payment(
                db,
                ctx["org_a"],
                ctx["user_a"],
                PaymentCreate(
                    invoice_id=invoice.id,
                    amount=Decimal("150.00"),
                    payment_date=date(2026, 12, 2),
                    payment_method="cash",
                ),
            )
        assert _executions_for(db, ctx["org_a"], wf_pay.id) == []
    finally:
        db.close()


def test_dispatch_failure_rolls_back_business_record_atomically(test_db, ctx, monkeypatch):
    db = test_db()
    try:

        def boom(db_session, event_obj, *, commit=True):
            assert commit is False
            raise RuntimeError("Simulated dispatch failure")

        monkeypatch.setattr(lead_service, "dispatch_business_event", boom)

        with pytest.raises(RuntimeError, match="Simulated dispatch failure"):
            create_lead(
                db,
                ctx["org_a"],
                ctx["user_a"],
                LeadCreate(name="Rollback Lead", email="rb@example.com"),
            )

        assert list(db.scalars(select(Lead)).all()) == []
        assert _executions_for(db, ctx["org_a"]) == []
    finally:
        db.close()


def test_invalid_workflow_config_is_skipped_without_blocking_business_create(test_db, ctx):
    db = test_db()
    try:
        wf_bad = _add_workflow(
            db,
            ctx["org_a"],
            ctx["user_a"],
            "Bad Config",
            event_type="lead.created",
            action_config={"action": "unknown_action"},
        )
        wf_good = _add_workflow(
            db,
            ctx["org_a"],
            ctx["user_a"],
            "Good Config",
            event_type="lead.created",
            action_config=READ_ACTION.copy(),
        )
        lead = create_lead(db, ctx["org_a"], ctx["user_a"], LeadCreate(name="Resilient Lead"))
        assert lead.id is not None
        assert _executions_for(db, ctx["org_a"], wf_bad.id) == []
        assert len(_executions_for(db, ctx["org_a"], wf_good.id)) == 1
    finally:
        db.close()


def test_event_dispatch_error_log_omits_raw_exception_details(
    test_db,
    ctx,
    monkeypatch,
    caplog,
):
    secret_detail = "secret-event-db-token"
    db = test_db()
    try:
        _add_workflow(
            db,
            ctx["org_a"],
            ctx["user_a"],
            "Failing Event Workflow",
            event_type="lead.created",
            action_config=READ_ACTION.copy(),
        )

        def failing_flush(*args, **kwargs):
            raise RuntimeError(secret_detail)

        monkeypatch.setattr(db, "flush", failing_flush)

        event = BusinessEvent(
            organization_id=ctx["org_a"],
            event_id="lead:created:log-test",
            event_type="lead.created",
            payload={"lead_id": "log-test"},
        )
        with caplog.at_level("ERROR", logger="app.services.event_trigger_service"):
            created = dispatch_business_event(db, event, commit=True)

        assert created == []
        assert "error_type=RuntimeError" in caplog.text
        assert secret_detail not in caplog.text
        assert "Traceback" not in caplog.text
        assert all(record.exc_info is None for record in caplog.records)
    finally:
        db.close()
