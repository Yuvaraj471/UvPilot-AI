import json
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID

from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.agents.finance_agent import run_finance_agent
from app.agents.lead_agent import run_lead_agent
from app.agents.operations_agent import run_operations_agent
from app.agents.project_agent import run_project_agent
from app.core.llm import AIProviderUpstreamError, classify_ai_provider_error
from app.core.logging import get_logger
from app.models.expense import Expense
from app.models.invoice import Invoice
from app.models.lead import Lead
from app.models.project import Project
from app.models.task import Task
from app.schemas.agent import (
    AgentAnalysisResponse,
    LeadAgentResponse,
    SpecializedAgentResponse,
)
from app.schemas.ai import LeadClassificationResponse
from app.services.ai_usage_service import enforce_ai_quota, record_generation_success
from app.services.analytics_service import get_financial_analytics
from app.services.automation_execution_service import get_automation_execution_summary

logger = get_logger(__name__)

MAX_PROJECT_SNAPSHOTS = 20
MAX_EXPENSE_CATEGORIES = 25


class AgentResourceNotFoundError(Exception):
    """Raised when an explicitly referenced resource is absent or owned by another org."""


def _utc_bounds(start_date: date, end_date: date) -> tuple[datetime, datetime]:
    start_dt = datetime.combine(start_date, time.min, tzinfo=UTC)
    end_dt = datetime.combine(end_date + timedelta(days=1), time.min, tzinfo=UTC)
    return start_dt, end_dt


def _handle_provider_call(
    *,
    agent_name: str,
    organization_id: UUID,
    user_id: UUID,
    fn,
):
    """Enforce org/user AI quota once, invoke provider safely, and classify failures."""

    enforce_ai_quota(organization_id=organization_id, user_id=user_id)

    try:
        raw_result = fn()
    except Exception as exc:
        classified = classify_ai_provider_error(exc)
        if classified is not None:
            logger.warning(
                "Specialized agent provider error (agent=%s code=%s status=%s error_type=%s).",
                agent_name,
                classified.code,
                classified.status_code,
                type(exc).__name__,
                extra={
                    "error_code": classified.code,
                    "status_code": classified.status_code,
                    "provider_status_code": classified.provider_status_code,
                    "error_type": type(exc).__name__,
                    "organization_id": str(organization_id),
                },
            )
            raise classified from exc
        raise

    record_generation_success(organization_id=organization_id)
    return raw_result


def _normalize_structured_lead_field(value: str | None, max_length: int) -> str | None:
    if not isinstance(value, str):
        return None
    normalized = " ".join(value.split())
    if not normalized:
        return None
    return normalized[:max_length]


def _build_lead_enquiry_from_record(
    db: Session,
    *,
    organization_id: UUID,
    lead_id: UUID,
) -> str:
    """Load structured lead qualification fields strictly within organization_id.

    Excludes direct PII fields (name, email, phone) and free-text lead.notes
    because no reliable PII sanitization mechanism exists in this repository.
    """

    lead = db.scalar(
        select(Lead).where(
            Lead.id == lead_id,
            Lead.organization_id == organization_id,
        )
    )
    if lead is None:
        raise AgentResourceNotFoundError("Lead not found.")

    parts = [f"Lead status: {lead.status}"]
    normalized_source = _normalize_structured_lead_field(lead.source, 100)
    if normalized_source is not None:
        parts.append(f"Source: {normalized_source}")
    normalized_company = _normalize_structured_lead_field(lead.company, 150)
    if normalized_company is not None:
        parts.append(f"Company: {normalized_company}")

    if len(parts) < 2:
        raise ValueError("Lead does not contain enough structured qualification context.")

    context = "\n".join(parts).strip()
    if len(context) < 10:
        raise ValueError("Lead does not contain enough structured qualification context.")
    return context


def run_lead_agent_for_org(
    db: Session,
    *,
    organization_id: UUID,
    user_id: UUID,
    lead_id: UUID | None = None,
    enquiry: str | None = None,
) -> LeadAgentResponse:
    """Run read-only Lead Agent classification with strict org isolation and quotas.

    Note: free-text enquiry responses are intentionally NOT cached.
    """

    if lead_id is not None:
        text = _build_lead_enquiry_from_record(
            db,
            organization_id=organization_id,
            lead_id=lead_id,
        )
    elif enquiry is not None:
        text = enquiry.strip()
    else:
        raise ValueError("Provide exactly one of 'lead_id' or 'enquiry'.")

    raw = _handle_provider_call(
        agent_name="lead",
        organization_id=organization_id,
        user_id=user_id,
        fn=lambda: run_lead_agent(text),
    )

    try:
        classification = LeadClassificationResponse.model_validate(raw)
    except ValidationError as exc:
        logger.warning(
            "Invalid lead agent output rejected (error_type=%s).",
            type(exc).__name__,
            extra={
                "error_type": type(exc).__name__,
                "organization_id": str(organization_id),
            },
        )
        raise AIProviderUpstreamError() from exc

    return LeadAgentResponse(
        organization_id=organization_id,
        lead_id=lead_id,
        classification=classification,
    )


def _build_project_context(
    db: Session,
    *,
    organization_id: UUID,
    project_id: UUID | None,
    start_date: date | None,
    end_date: date | None,
) -> dict[str, Any]:
    """Build bounded, PII-free, org-scoped project & task summary context."""

    today = datetime.now(UTC).date()
    project_filters = [Project.organization_id == organization_id]
    task_filters = [Task.organization_id == organization_id]

    if start_date is not None and end_date is not None:
        start_dt, end_dt = _utc_bounds(start_date, end_date)
        project_filters.extend([Project.created_at >= start_dt, Project.created_at < end_dt])
        task_filters.extend([Task.created_at >= start_dt, Task.created_at < end_dt])

    if project_id is not None:
        project = db.scalar(
            select(Project).where(
                Project.id == project_id,
                Project.organization_id == organization_id,
            )
        )
        if project is None:
            raise AgentResourceNotFoundError("Project not found.")
        task_filters.append(Task.project_id == project_id)
        selected_project: dict[str, Any] | None = {
            "status": project.status,
            "priority": project.priority,
            "start_date": project.start_date.isoformat() if project.start_date else None,
            "due_date": project.due_date.isoformat() if project.due_date else None,
            "is_overdue": bool(
                project.due_date
                and project.due_date < today
                and project.status not in {"completed", "cancelled"}
            ),
        }
        status_counts: dict[str, int] = {project.status: 1}
        overdue_projects = 1 if selected_project["is_overdue"] else 0
        recent_projects: list[dict[str, Any]] = []
    else:
        selected_project = None
        status_rows = db.execute(
            select(Project.status, func.count(Project.id))
            .where(*project_filters)
            .group_by(Project.status)
        ).all()
        status_counts = {str(status): int(count) for status, count in status_rows}
        overdue_projects = int(
            db.scalar(
                select(func.count(Project.id)).where(
                    *project_filters,
                    Project.due_date.is_not(None),
                    Project.due_date < today,
                    Project.status.notin_(["completed", "cancelled"]),
                )
            )
            or 0
        )
        project_rows = db.execute(
            select(
                Project.status,
                Project.priority,
                Project.due_date,
            )
            .where(*project_filters)
            .order_by(Project.updated_at.desc())
            .limit(MAX_PROJECT_SNAPSHOTS)
        ).all()
        recent_projects = [
            {
                "status": p_status,
                "priority": p_priority,
                "due_date": p_due.isoformat() if p_due else None,
            }
            for p_status, p_priority, p_due in project_rows
        ]

    task_status_rows = db.execute(
        select(Task.status, func.count(Task.id)).where(*task_filters).group_by(Task.status)
    ).all()
    task_priority_rows = db.execute(
        select(Task.priority, func.count(Task.id)).where(*task_filters).group_by(Task.priority)
    ).all()
    overdue_tasks = int(
        db.scalar(
            select(func.count(Task.id)).where(
                *task_filters,
                Task.due_date.is_not(None),
                Task.due_date < today,
                Task.status.notin_(["completed", "cancelled"]),
            )
        )
        or 0
    )

    return {
        "as_of_date": today.isoformat(),
        "date_range": (
            {"start_date": start_date.isoformat(), "end_date": end_date.isoformat()}
            if start_date and end_date
            else None
        ),
        "project_filter_applied": project_id is not None,
        "selected_project": selected_project,
        "project_counts_by_status": status_counts,
        "overdue_projects": overdue_projects,
        "recent_project_snapshots": recent_projects,
        "task_counts_by_status": {str(s): int(c) for s, c in task_status_rows},
        "task_counts_by_priority": {str(p): int(c) for p, c in task_priority_rows},
        "overdue_tasks": overdue_tasks,
    }


def _build_finance_context(
    db: Session,
    *,
    organization_id: UUID,
    start_date: date,
    end_date: date,
) -> dict[str, Any]:
    """Build bounded, multi-currency, PII-free financial aggregate context."""

    today = datetime.now(UTC).date()
    financial_metrics = get_financial_analytics(
        db=db,
        organization_id=organization_id,
        start_date=start_date,
        end_date=end_date,
    )

    invoice_status_rows = db.execute(
        select(
            Invoice.currency,
            Invoice.status,
            func.count(Invoice.id),
            func.coalesce(func.sum(Invoice.total_amount - Invoice.amount_paid), 0),
        )
        .where(
            Invoice.organization_id == organization_id,
            Invoice.issue_date >= start_date,
            Invoice.issue_date <= end_date,
        )
        .group_by(Invoice.currency, Invoice.status)
    ).all()

    overdue_rows = db.execute(
        select(
            Invoice.currency,
            func.count(Invoice.id),
            func.coalesce(func.sum(Invoice.total_amount - Invoice.amount_paid), 0),
        )
        .where(
            Invoice.organization_id == organization_id,
            Invoice.status.in_(["sent", "partially_paid"]),
            Invoice.due_date < today,
            Invoice.amount_paid < Invoice.total_amount,
        )
        .group_by(Invoice.currency)
    ).all()

    expense_rows = db.execute(
        select(
            Expense.currency,
            Expense.category,
            func.coalesce(func.sum(Expense.amount), 0),
        )
        .where(
            Expense.organization_id == organization_id,
            Expense.status == "recorded",
            Expense.expense_date >= start_date,
            Expense.expense_date <= end_date,
        )
        .group_by(Expense.currency, Expense.category)
        .order_by(func.sum(Expense.amount).desc())
        .limit(MAX_EXPENSE_CATEGORIES)
    ).all()

    return {
        "as_of_date": today.isoformat(),
        "date_range": {
            "start_date": start_date.isoformat(),
            "end_date": end_date.isoformat(),
        },
        "metrics_by_currency": [m.model_dump(mode="json") for m in financial_metrics],
        "invoices_by_currency_status": [
            {
                "currency": str(cur),
                "status": str(st),
                "count": int(cnt),
                "outstanding_amount": str(Decimal(str(out))),
            }
            for cur, st, cnt, out in invoice_status_rows
        ],
        "overdue_unpaid_invoices_by_currency": [
            {
                "currency": str(cur),
                "count": int(cnt),
                "overdue_balance": str(Decimal(str(bal))),
            }
            for cur, cnt, bal in overdue_rows
        ],
        "top_expense_categories": [
            {
                "currency": str(cur),
                "category": str(cat),
                "total_amount": str(Decimal(str(amt))),
            }
            for cur, cat, amt in expense_rows
        ],
    }


def _build_operations_context(
    db: Session,
    *,
    organization_id: UUID,
    start_date: date | None,
    end_date: date | None,
) -> dict[str, Any]:
    """Build anonymized, org-scoped workload and execution backlog context."""

    today = datetime.now(UTC).date()
    task_filters = [Task.organization_id == organization_id]
    if start_date is not None and end_date is not None:
        start_dt, end_dt = _utc_bounds(start_date, end_date)
        task_filters.extend([Task.created_at >= start_dt, Task.created_at < end_dt])

    status_rows = db.execute(
        select(Task.status, func.count(Task.id)).where(*task_filters).group_by(Task.status)
    ).all()
    priority_rows = db.execute(
        select(Task.priority, func.count(Task.id)).where(*task_filters).group_by(Task.priority)
    ).all()
    overdue_tasks = int(
        db.scalar(
            select(func.count(Task.id)).where(
                *task_filters,
                Task.due_date.is_not(None),
                Task.due_date < today,
                Task.status.notin_(["completed", "cancelled"]),
            )
        )
        or 0
    )
    unassigned_tasks = int(
        db.scalar(
            select(func.count(Task.id)).where(
                *task_filters,
                Task.assigned_to.is_(None),
                Task.status.notin_(["completed", "cancelled"]),
            )
        )
        or 0
    )
    workload_rows = db.execute(
        select(func.count(Task.id))
        .where(
            *task_filters,
            Task.assigned_to.is_not(None),
            Task.status.notin_(["completed", "cancelled"]),
        )
        .group_by(Task.assigned_to)
    ).all()
    active_workload_counts = sorted((int(cnt) for (cnt,) in workload_rows), reverse=True)[:50]

    automation_summary = get_automation_execution_summary(db, organization_id)

    return {
        "as_of_date": today.isoformat(),
        "date_range": (
            {"start_date": start_date.isoformat(), "end_date": end_date.isoformat()}
            if start_date and end_date
            else None
        ),
        "task_counts_by_status": {str(s): int(c) for s, c in status_rows},
        "task_counts_by_priority": {str(p): int(c) for p, c in priority_rows},
        "overdue_tasks": overdue_tasks,
        "unassigned_open_tasks": unassigned_tasks,
        "anonymized_open_tasks_per_assignee": active_workload_counts,
        "automation_execution_backlog": automation_summary.model_dump(mode="json"),
    }


def _run_analysis_agent(
    *,
    agent_name: str,
    organization_id: UUID,
    user_id: UUID,
    context_payload: dict[str, Any],
    scope: dict[str, Any],
    runner,
) -> SpecializedAgentResponse:
    serialized = json.dumps(context_payload, indent=2)
    raw = _handle_provider_call(
        agent_name=agent_name,
        organization_id=organization_id,
        user_id=user_id,
        fn=lambda: runner(serialized),
    )

    try:
        analysis = AgentAnalysisResponse.model_validate(raw)
    except ValidationError as exc:
        logger.warning(
            "Invalid specialized agent output rejected (agent=%s error_type=%s).",
            agent_name,
            type(exc).__name__,
            extra={
                "error_type": type(exc).__name__,
                "organization_id": str(organization_id),
            },
        )
        raise AIProviderUpstreamError() from exc

    return SpecializedAgentResponse(
        agent=agent_name,  # type: ignore[arg-type]
        organization_id=organization_id,
        scope=scope,
        analysis=analysis,
    )


def run_project_agent_for_org(
    db: Session,
    *,
    organization_id: UUID,
    user_id: UUID,
    project_id: UUID | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
) -> SpecializedAgentResponse:
    """Run read-only Project Agent analysis scoped strictly to organization_id."""

    context_payload = _build_project_context(
        db,
        organization_id=organization_id,
        project_id=project_id,
        start_date=start_date,
        end_date=end_date,
    )
    return _run_analysis_agent(
        agent_name="project",
        organization_id=organization_id,
        user_id=user_id,
        context_payload=context_payload,
        scope={
            "project_id": str(project_id) if project_id else None,
            "start_date": start_date.isoformat() if start_date else None,
            "end_date": end_date.isoformat() if end_date else None,
        },
        runner=run_project_agent,
    )


def run_finance_agent_for_org(
    db: Session,
    *,
    organization_id: UUID,
    user_id: UUID,
    start_date: date,
    end_date: date,
) -> SpecializedAgentResponse:
    """Run read-only Finance Agent analysis scoped strictly to organization_id."""

    context_payload = _build_finance_context(
        db,
        organization_id=organization_id,
        start_date=start_date,
        end_date=end_date,
    )
    return _run_analysis_agent(
        agent_name="finance",
        organization_id=organization_id,
        user_id=user_id,
        context_payload=context_payload,
        scope={
            "start_date": start_date.isoformat(),
            "end_date": end_date.isoformat(),
        },
        runner=run_finance_agent,
    )


def run_operations_agent_for_org(
    db: Session,
    *,
    organization_id: UUID,
    user_id: UUID,
    start_date: date | None = None,
    end_date: date | None = None,
) -> SpecializedAgentResponse:
    """Run read-only Operations Agent analysis scoped strictly to organization_id."""

    context_payload = _build_operations_context(
        db,
        organization_id=organization_id,
        start_date=start_date,
        end_date=end_date,
    )
    return _run_analysis_agent(
        agent_name="operations",
        organization_id=organization_id,
        user_id=user_id,
        context_payload=context_payload,
        scope={
            "start_date": start_date.isoformat() if start_date else None,
            "end_date": end_date.isoformat() if end_date else None,
        },
        runner=run_operations_agent,
    )
