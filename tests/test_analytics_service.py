from datetime import UTC, date, datetime, timedelta, timezone
from decimal import Decimal

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.core.database import Base
from app.models.client import Client
from app.models.expense import Expense
from app.models.lead import Lead
from app.models.organization import Organization
from app.models.organization_membership import OrganizationMembership
from app.models.project import Project
from app.models.task import Task
from app.models.user import User
from app.schemas.invoice import InvoiceCreate, InvoiceItemCreate
from app.schemas.payment import PaymentCreate
from app.services.analytics_service import (
    MAX_ANALYTICS_DATE_RANGE_DAYS,
    _utc_timestamp_range,
    get_business_analytics,
    get_financial_analytics,
    get_lead_analytics,
    get_project_analytics,
    get_task_analytics,
)
from app.services.invoice_service import create_invoice, send_invoice
from app.services.payment_service import create_payment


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
def analytics_context(test_db):
    """Create an organization with financial records."""

    db = test_db()

    organization = Organization(
        name="Analytics Test Store",
        email="analytics-store@example.com",
    )

    user = User(
        email="analytics-owner@example.com",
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

    client = Client(
        organization_id=organization.id,
        name="Analytics Test Client",
        email="analytics-client@example.com",
        created_by=user.id,
    )

    db.add_all([membership, client])
    db.commit()

    invoice = create_invoice(
        db,
        organization.id,
        user.id,
        InvoiceCreate(
            client_id=client.id,
            issue_date=date(2026, 12, 20),
            due_date=date(2027, 1, 20),
            items=[
                InvoiceItemCreate(
                    description="Development Service",
                    quantity=Decimal("1"),
                    unit_price=Decimal("10000.00"),
                )
            ],
        ),
    )

    send_invoice(db, organization.id, invoice.id)

    create_payment(
        db,
        organization.id,
        user.id,
        PaymentCreate(
            invoice_id=invoice.id,
            amount=Decimal("4000.00"),
            payment_date=date(2026, 12, 21),
            payment_method="upi",
        ),
    )

    expense = Expense(
        organization_id=organization.id,
        title="Software Subscription",
        category="software",
        amount=Decimal("1500.00"),
        currency="INR",
        expense_date=date(2026, 12, 22),
        status="recorded",
        created_by=user.id,
    )

    db.add(expense)
    db.commit()

    context = {
        "organization_id": organization.id,
        "invoice_id": invoice.id,
    }

    db.close()
    return context


def test_get_financial_analytics_success(test_db, analytics_context):
    db = test_db()

    try:
        results = get_financial_analytics(
            db,
            analytics_context["organization_id"],
            date(2026, 12, 1),
            date(2026, 12, 31),
        )

        assert len(results) == 1

        result = results[0]

        assert result.currency == "INR"
        assert result.collected_revenue == Decimal("4000.00")
        assert result.invoiced_revenue == Decimal("10000.00")
        assert result.outstanding_balance == Decimal("6000.00")
        assert result.total_expenses == Decimal("1500.00")
        assert result.net_cash_flow == Decimal("2500.00")

    finally:
        db.close()


def test_financial_analytics_respects_date_range(
    test_db,
    analytics_context,
):
    db = test_db()

    try:
        results = get_financial_analytics(
            db,
            analytics_context["organization_id"],
            date(2026, 12, 23),
            date(2026, 12, 31),
        )

        assert results == []

    finally:
        db.close()


def test_financial_analytics_excludes_another_organization(
    test_db,
    analytics_context,
):
    db = test_db()

    try:
        other_organization = Organization(
            name="Other Analytics Store",
            email="other-analytics@example.com",
        )

        db.add(other_organization)
        db.commit()

        results = get_financial_analytics(
            db,
            other_organization.id,
            date(2026, 12, 1),
            date(2026, 12, 31),
        )

        assert results == []

    finally:
        db.close()


def test_get_lead_analytics_success(test_db, analytics_context):
    db = test_db()

    try:
        user = db.query(User).first()

        leads = [
            Lead(
                organization_id=analytics_context["organization_id"],
                name="Converted Lead",
                status="converted",
                created_by=user.id,
                created_at=datetime(2026, 12, 10),
            ),
            Lead(
                organization_id=analytics_context["organization_id"],
                name="New Lead",
                status="new",
                created_by=user.id,
                created_at=datetime(2026, 12, 15),
            ),
            Lead(
                organization_id=analytics_context["organization_id"],
                name="Another Converted Lead",
                status="converted",
                created_by=user.id,
                created_at=datetime(2026, 12, 20),
            ),
        ]

        db.add_all(leads)
        db.commit()

        result = get_lead_analytics(
            db,
            analytics_context["organization_id"],
            date(2026, 12, 1),
            date(2026, 12, 31),
        )

        assert result.total_leads == 3
        assert result.converted_leads == 2
        assert result.conversion_rate == 66.67

    finally:
        db.close()


def test_get_lead_analytics_without_leads(test_db, analytics_context):
    db = test_db()

    try:
        result = get_lead_analytics(
            db,
            analytics_context["organization_id"],
            date(2027, 1, 1),
            date(2027, 1, 31),
        )

        assert result.total_leads == 0
        assert result.converted_leads == 0
        assert result.conversion_rate == 0.0

    finally:
        db.close()


def test_get_project_analytics_success(test_db, analytics_context):
    db = test_db()

    try:
        user = db.query(User).first()
        organization_id = analytics_context["organization_id"]

        projects = [
            Project(
                organization_id=organization_id,
                name="Active Project",
                status="active",
                due_date=date(2026, 12, 20),
                created_by=user.id,
                created_at=datetime(2026, 12, 5, tzinfo=UTC),
            ),
            Project(
                organization_id=organization_id,
                name="Completed Project",
                status="completed",
                due_date=date(2026, 12, 15),
                created_by=user.id,
                created_at=datetime(2026, 12, 5, tzinfo=UTC),
            ),
            Project(
                organization_id=organization_id,
                name="Overdue Project",
                status="on_hold",
                due_date=date(2026, 12, 10),
                created_by=user.id,
                created_at=datetime(2026, 12, 5, tzinfo=UTC),
            ),
            Project(
                organization_id=organization_id,
                name="Upcoming Project",
                status="planning",
                due_date=date(2027, 1, 15),
                created_by=user.id,
                created_at=datetime(2026, 12, 5, tzinfo=UTC),
            ),
        ]

        db.add_all(projects)
        db.commit()

        result = get_project_analytics(
            db,
            organization_id,
            date(2026, 12, 1),
            date(2026, 12, 26),
        )

        assert result.total_projects == 4
        assert result.active_projects == 1
        assert result.completed_projects == 1
        assert result.overdue_projects == 2

    finally:
        db.close()


def test_project_analytics_excludes_another_organization(
    test_db,
    analytics_context,
):
    db = test_db()

    try:
        other_organization = Organization(
            name="Other Project Store",
            email="other-project@example.com",
        )

        db.add(other_organization)
        db.commit()

        result = get_project_analytics(
            db,
            other_organization.id,
            date(2026, 12, 1),
            date(2026, 12, 26),
        )

        assert result.total_projects == 0
        assert result.active_projects == 0
        assert result.completed_projects == 0
        assert result.overdue_projects == 0

    finally:
        db.close()


def test_get_task_analytics_success(test_db, analytics_context):
    db = test_db()

    try:
        user = db.query(User).first()
        organization_id = analytics_context["organization_id"]

        project = Project(
            organization_id=organization_id,
            name="Task Analytics Project",
            status="active",
            created_by=user.id,
            created_at=datetime(2026, 12, 5, tzinfo=UTC),
        )

        db.add(project)
        db.flush()

        tasks = [
            Task(
                organization_id=organization_id,
                project_id=project.id,
                title="Completed Task",
                status="completed",
                due_date=date(2026, 12, 10),
                created_by=user.id,
                created_at=datetime(2026, 12, 5, tzinfo=UTC),
            ),
            Task(
                organization_id=organization_id,
                project_id=project.id,
                title="Pending Task",
                status="todo",
                due_date=date(2027, 1, 10),
                created_by=user.id,
                created_at=datetime(2026, 12, 5, tzinfo=UTC),
            ),
            Task(
                organization_id=organization_id,
                project_id=project.id,
                title="Overdue Task",
                status="in_progress",
                due_date=date(2026, 12, 20),
                created_by=user.id,
                created_at=datetime(2026, 12, 5, tzinfo=UTC),
            ),
            Task(
                organization_id=organization_id,
                project_id=project.id,
                title="Cancelled Task",
                status="cancelled",
                due_date=date(2026, 12, 15),
                created_by=user.id,
                created_at=datetime(2026, 12, 5, tzinfo=UTC),
            ),
        ]

        db.add_all(tasks)
        db.commit()

        result = get_task_analytics(
            db,
            organization_id,
            date(2026, 12, 1),
            date(2026, 12, 26),
        )

        assert result.total_tasks == 4
        assert result.completed_tasks == 1
        assert result.pending_tasks == 2
        assert result.overdue_tasks == 1

    finally:
        db.close()


def test_task_analytics_excludes_another_organization(
    test_db,
    analytics_context,
):
    db = test_db()

    try:
        other_organization = Organization(
            name="Other Task Store",
            email="other-task@example.com",
        )

        db.add(other_organization)
        db.commit()

        result = get_task_analytics(
            db,
            other_organization.id,
            date(2026, 12, 1),
            date(2026, 12, 26),
        )

        assert result.total_tasks == 0
        assert result.completed_tasks == 0
        assert result.pending_tasks == 0
        assert result.overdue_tasks == 0

    finally:
        db.close()


def test_get_business_analytics_success(test_db, analytics_context):
    db = test_db()

    try:
        result = get_business_analytics(
            db=db,
            organization_id=analytics_context["organization_id"],
            start_date=date(2026, 12, 1),
            end_date=date(2026, 12, 31),
        )

        assert result.organization_id == analytics_context["organization_id"]
        assert result.start_date == date(2026, 12, 1)
        assert result.end_date == date(2026, 12, 31)

        assert len(result.financial) == 1
        assert result.financial[0].collected_revenue == Decimal("4000.00")
        assert result.leads.total_leads == 0
        assert result.projects.total_projects == 0
        assert result.tasks.total_tasks == 0

    finally:
        db.close()


def test_get_business_analytics_invalid_date_range(test_db, analytics_context):
    db = test_db()

    try:
        with pytest.raises(
            ValueError,
            match="Start date cannot be after end date",
        ):
            get_business_analytics(
                db=db,
                organization_id=analytics_context["organization_id"],
                start_date=date(2026, 12, 31),
                end_date=date(2026, 12, 1),
            )

    finally:
        db.close()


def test_utc_half_open_boundaries_across_leads_projects_tasks(test_db, analytics_context):
    start_date = date(2026, 12, 1)
    end_date = date(2026, 12, 31)
    start_dt, end_dt = _utc_timestamp_range(start_date, end_date)
    assert start_dt == datetime(2026, 12, 1, 0, 0, 0, tzinfo=UTC)
    assert end_dt == datetime(2027, 1, 1, 0, 0, 0, tzinfo=UTC)
    assert MAX_ANALYTICS_DATE_RANGE_DAYS == 366

    db = test_db()
    try:
        user = db.query(User).first()
        org_id = analytics_context["organization_id"]

        before_start = datetime(2026, 11, 30, 23, 59, 59, 999999, tzinfo=UTC)
        at_start = datetime(2026, 12, 1, 0, 0, 0, tzinfo=UTC)
        just_before_end = datetime(2026, 12, 31, 23, 59, 59, 999999, tzinfo=UTC)
        at_end_exclusive = datetime(2027, 1, 1, 0, 0, 0, tzinfo=UTC)
        # 2026-12-01 02:00+05:30 == 2026-11-30 20:30 UTC (outside range in UTC)
        ist_before_utc = datetime(
            2026,
            12,
            1,
            2,
            0,
            0,
            tzinfo=timezone(timedelta(hours=5, minutes=30)),
        ).astimezone(UTC)
        assert ist_before_utc < start_dt

        db.add_all(
            [
                Lead(
                    organization_id=org_id,
                    name="Before",
                    status="new",
                    created_by=user.id,
                    created_at=before_start,
                ),
                Lead(
                    organization_id=org_id,
                    name="Start",
                    status="new",
                    created_by=user.id,
                    created_at=at_start,
                ),
                Lead(
                    organization_id=org_id,
                    name="EndIn",
                    status="converted",
                    created_by=user.id,
                    created_at=just_before_end,
                ),
                Lead(
                    organization_id=org_id,
                    name="EndOut",
                    status="new",
                    created_by=user.id,
                    created_at=at_end_exclusive,
                ),
                Lead(
                    organization_id=org_id,
                    name="ISTOut",
                    status="new",
                    created_by=user.id,
                    created_at=ist_before_utc,
                ),
            ]
        )
        p_in = Project(
            organization_id=org_id,
            name="P Start",
            status="active",
            created_by=user.id,
            created_at=at_start,
        )
        p_end_in = Project(
            organization_id=org_id,
            name="P EndIn",
            status="completed",
            created_by=user.id,
            created_at=just_before_end,
        )
        p_before = Project(
            organization_id=org_id,
            name="P Before",
            status="active",
            created_by=user.id,
            created_at=before_start,
        )
        p_after = Project(
            organization_id=org_id,
            name="P After",
            status="active",
            created_by=user.id,
            created_at=at_end_exclusive,
        )
        db.add_all([p_in, p_end_in, p_before, p_after])
        db.flush()

        db.add_all(
            [
                Task(
                    organization_id=org_id,
                    project_id=p_in.id,
                    title="T Before",
                    status="todo",
                    created_by=user.id,
                    created_at=before_start,
                ),
                Task(
                    organization_id=org_id,
                    project_id=p_in.id,
                    title="T Start",
                    status="todo",
                    created_by=user.id,
                    created_at=at_start,
                ),
                Task(
                    organization_id=org_id,
                    project_id=p_in.id,
                    title="T EndIn",
                    status="completed",
                    created_by=user.id,
                    created_at=just_before_end,
                ),
                Task(
                    organization_id=org_id,
                    project_id=p_in.id,
                    title="T After",
                    status="todo",
                    created_by=user.id,
                    created_at=at_end_exclusive,
                ),
            ]
        )
        db.commit()

        lead_res = get_lead_analytics(db, org_id, start_date, end_date)
        assert lead_res.total_leads == 2
        assert lead_res.converted_leads == 1
        assert get_project_analytics(db, org_id, start_date, end_date).total_projects == 2
        task_res = get_task_analytics(db, org_id, start_date, end_date)
        assert task_res.total_tasks == 2
        assert task_res.completed_tasks == 1
    finally:
        db.close()


def test_analytics_service_rejects_range_exceeding_366_days(test_db, analytics_context):
    db = test_db()
    try:
        res = get_business_analytics(
            db,
            analytics_context["organization_id"],
            date(2024, 1, 1),
            date(2024, 12, 31),
        )
        assert res.start_date == date(2024, 1, 1)

        with pytest.raises(ValueError, match="cannot exceed 366 days"):
            get_business_analytics(
                db,
                analytics_context["organization_id"],
                date(2026, 1, 1),
                date(2027, 1, 2),
            )
    finally:
        db.close()
