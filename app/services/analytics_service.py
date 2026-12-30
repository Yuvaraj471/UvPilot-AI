from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.expense import Expense
from app.models.invoice import Invoice
from app.models.lead import Lead
from app.models.payment import Payment
from app.models.project import Project
from app.models.task import Task
from app.schemas.analytics import (
    BusinessAnalyticsResponse,
    FinancialMetric,
    LeadAnalyticsResponse,
    ProjectAnalyticsResponse,
    TaskAnalyticsResponse,
)

MAX_ANALYTICS_DATE_RANGE_DAYS = 366


def validate_date_range(start_date: date, end_date: date) -> None:
    """Validate an inclusive calendar-date range for analytics queries."""

    if start_date > end_date:
        raise ValueError("Start date cannot be after end date.")

    if (end_date - start_date).days + 1 > MAX_ANALYTICS_DATE_RANGE_DAYS:
        raise ValueError(f"Date range cannot exceed {MAX_ANALYTICS_DATE_RANGE_DAYS} days.")

    if end_date == date.max:
        raise ValueError("End date is out of supported range.")


def _utc_timestamp_range(start_date: date, end_date: date) -> tuple[datetime, datetime]:
    """Return half-open UTC timestamp bounds [start, end_next_day) for inclusive dates."""

    validate_date_range(start_date, end_date)
    start_dt = datetime.combine(start_date, time.min, tzinfo=UTC)
    end_dt = datetime.combine(end_date + timedelta(days=1), time.min, tzinfo=UTC)
    return start_dt, end_dt


def get_financial_analytics(
    db: Session,
    organization_id: UUID,
    start_date: date,
    end_date: date,
) -> list[FinancialMetric]:
    """Calculate organization financial metrics grouped by currency."""

    validate_date_range(start_date, end_date)

    currencies = set()

    payment_rows = (
        db.query(
            Invoice.currency,
            func.coalesce(func.sum(Payment.amount), 0),
        )
        .join(Payment, Payment.invoice_id == Invoice.id)
        .filter(
            Invoice.organization_id == organization_id,
            Invoice.status.in_(["sent", "partially_paid", "paid"]),
            Payment.payment_date >= start_date,
            Payment.payment_date <= end_date,
        )
        .group_by(Invoice.currency)
        .all()
    )

    invoiced_rows = (
        db.query(
            Invoice.currency,
            func.coalesce(func.sum(Invoice.total_amount), 0),
            func.coalesce(
                func.sum(Invoice.total_amount - Invoice.amount_paid),
                0,
            ),
        )
        .filter(
            Invoice.organization_id == organization_id,
            Invoice.status.in_(["sent", "partially_paid", "paid"]),
            Invoice.issue_date >= start_date,
            Invoice.issue_date <= end_date,
        )
        .group_by(Invoice.currency)
        .all()
    )

    expense_rows = (
        db.query(
            Expense.currency,
            func.coalesce(func.sum(Expense.amount), 0),
        )
        .filter(
            Expense.organization_id == organization_id,
            Expense.status == "recorded",
            Expense.expense_date >= start_date,
            Expense.expense_date <= end_date,
        )
        .group_by(Expense.currency)
        .all()
    )

    collected_by_currency = {currency: Decimal(str(amount)) for currency, amount in payment_rows}

    invoiced_by_currency = {}
    outstanding_by_currency = {}

    for currency, invoiced, outstanding in invoiced_rows:
        invoiced_by_currency[currency] = Decimal(str(invoiced))
        outstanding_by_currency[currency] = Decimal(str(outstanding))

    expenses_by_currency = {currency: Decimal(str(amount)) for currency, amount in expense_rows}

    currencies.update(collected_by_currency)
    currencies.update(invoiced_by_currency)
    currencies.update(expenses_by_currency)

    results = []

    for currency in sorted(currencies):
        collected = collected_by_currency.get(currency, Decimal("0.00"))
        invoiced = invoiced_by_currency.get(currency, Decimal("0.00"))
        outstanding = outstanding_by_currency.get(
            currency,
            Decimal("0.00"),
        )
        expenses = expenses_by_currency.get(currency, Decimal("0.00"))

        results.append(
            FinancialMetric(
                currency=currency,
                collected_revenue=collected,
                invoiced_revenue=invoiced,
                outstanding_balance=outstanding,
                total_expenses=expenses,
                net_cash_flow=collected - expenses,
            )
        )

    return results


def get_lead_analytics(
    db: Session,
    organization_id: UUID,
    start_date: date,
    end_date: date,
) -> LeadAnalyticsResponse:
    """Calculate lead conversion metrics for an organization."""

    start_dt, end_dt = _utc_timestamp_range(start_date, end_date)

    total_leads = (
        db.query(func.count(Lead.id))
        .filter(
            Lead.organization_id == organization_id,
            Lead.created_at >= start_dt,
            Lead.created_at < end_dt,
        )
        .scalar()
    )

    converted_leads = (
        db.query(func.count(Lead.id))
        .filter(
            Lead.organization_id == organization_id,
            Lead.status == "converted",
            Lead.created_at >= start_dt,
            Lead.created_at < end_dt,
        )
        .scalar()
    )

    conversion_rate = (converted_leads / total_leads) * 100 if total_leads else 0.0

    return LeadAnalyticsResponse(
        total_leads=total_leads,
        converted_leads=converted_leads,
        conversion_rate=round(conversion_rate, 2),
    )


def get_project_analytics(
    db: Session,
    organization_id: UUID,
    start_date: date,
    end_date: date,
) -> ProjectAnalyticsResponse:
    """Calculate project performance metrics for an organization."""

    start_dt, end_dt = _utc_timestamp_range(start_date, end_date)

    base_query = db.query(Project).filter(
        Project.organization_id == organization_id,
        Project.created_at >= start_dt,
        Project.created_at < end_dt,
    )

    total_projects = base_query.count()

    active_projects = base_query.filter(
        Project.status == "active",
    ).count()

    completed_projects = base_query.filter(
        Project.status == "completed",
    ).count()

    overdue_projects = base_query.filter(
        Project.due_date < end_date,
        Project.status.notin_(["completed", "cancelled"]),
    ).count()

    return ProjectAnalyticsResponse(
        total_projects=total_projects,
        active_projects=active_projects,
        completed_projects=completed_projects,
        overdue_projects=overdue_projects,
    )


def get_task_analytics(
    db: Session,
    organization_id: UUID,
    start_date: date,
    end_date: date,
) -> TaskAnalyticsResponse:
    """Calculate task performance metrics for an organization."""

    start_dt, end_dt = _utc_timestamp_range(start_date, end_date)

    base_query = db.query(Task).filter(
        Task.organization_id == organization_id,
        Task.created_at >= start_dt,
        Task.created_at < end_dt,
    )

    total_tasks = base_query.count()

    completed_tasks = base_query.filter(
        Task.status == "completed",
    ).count()

    pending_tasks = base_query.filter(
        Task.status.notin_(["completed", "cancelled"]),
    ).count()

    overdue_tasks = base_query.filter(
        Task.due_date < end_date,
        Task.status.notin_(["completed", "cancelled"]),
    ).count()

    return TaskAnalyticsResponse(
        total_tasks=total_tasks,
        completed_tasks=completed_tasks,
        pending_tasks=pending_tasks,
        overdue_tasks=overdue_tasks,
    )


def get_business_analytics(
    db: Session,
    organization_id: UUID,
    start_date: date,
    end_date: date,
) -> BusinessAnalyticsResponse:
    """Calculate combined business analytics for an organization."""

    validate_date_range(start_date, end_date)

    financial = get_financial_analytics(
        db,
        organization_id,
        start_date,
        end_date,
    )

    leads = get_lead_analytics(
        db,
        organization_id,
        start_date,
        end_date,
    )

    projects = get_project_analytics(
        db,
        organization_id,
        start_date,
        end_date,
    )

    tasks = get_task_analytics(
        db,
        organization_id,
        start_date,
        end_date,
    )

    return BusinessAnalyticsResponse(
        organization_id=organization_id,
        start_date=start_date,
        end_date=end_date,
        financial=financial,
        leads=leads,
        projects=projects,
        tasks=tasks,
    )
