from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.expense import Expense
from app.models.organization_membership import OrganizationMembership
from app.models.project import Project
from app.schemas.expense import ExpenseCreate, ExpenseUpdate


def _validate_project(
    db: Session,
    organization_id: UUID,
    project_id: UUID | None,
) -> None:
    """Ensure the selected project belongs to the organization."""

    if project_id is None:
        return

    statement = select(Project.id).where(
        Project.id == project_id,
        Project.organization_id == organization_id,
    )

    if db.scalar(statement) is None:
        raise ValueError("Project does not belong to this organization.")


def _validate_created_by(
    db: Session,
    organization_id: UUID,
    user_id: UUID,
) -> None:
    """Ensure the creator is an active organization member."""

    statement = select(OrganizationMembership.id).where(
        OrganizationMembership.organization_id == organization_id,
        OrganizationMembership.user_id == user_id,
        OrganizationMembership.is_active.is_(True),
    )

    if db.scalar(statement) is None:
        raise ValueError("Creator is not an active organization member.")


def create_expense(
    db: Session,
    organization_id: UUID,
    user_id: UUID,
    expense_data: ExpenseCreate,
) -> Expense:
    """Record an expense within an organization."""

    data = expense_data.model_dump()

    _validate_project(db, organization_id, data.get("project_id"))
    _validate_created_by(db, organization_id, user_id)

    expense = Expense(
        **data,
        organization_id=organization_id,
        created_by=user_id,
    )

    try:
        db.add(expense)
        db.commit()
        db.refresh(expense)
    except Exception:
        db.rollback()
        raise

    return expense


def get_expense(
    db: Session,
    organization_id: UUID,
    expense_id: UUID,
) -> Expense | None:
    """Retrieve an expense belonging to the organization."""

    statement = select(Expense).where(
        Expense.id == expense_id,
        Expense.organization_id == organization_id,
    )

    return db.scalar(statement)


def list_expenses(
    db: Session,
    organization_id: UUID,
    skip: int = 0,
    limit: int = 20,
    search: str | None = None,
    expense_category: str | None = None,
    expense_status: str | None = None,
) -> tuple[list[Expense], int]:
    """Return paginated expenses belonging to an organization."""

    filters = [Expense.organization_id == organization_id]

    if search:
        search_term = f"%{search.strip()}%"
        filters.append(Expense.title.ilike(search_term) | Expense.description.ilike(search_term))

    if expense_category:
        filters.append(Expense.category == expense_category)

    if expense_status:
        filters.append(Expense.status == expense_status)

    items_statement = (
        select(Expense)
        .where(*filters)
        .order_by(Expense.expense_date.desc(), Expense.created_at.desc())
        .offset(skip)
        .limit(limit)
    )

    count_statement = select(func.count()).select_from(Expense).where(*filters)

    items = list(db.scalars(items_statement).all())
    total = db.scalar(count_statement) or 0

    return items, total


def update_expense(
    db: Session,
    expense: Expense,
    update_data: ExpenseUpdate,
    organization_id: UUID,
) -> Expense:
    """Update a recorded expense."""

    if expense.status != "recorded":
        raise ValueError("Only recorded expenses can be updated.")

    changes = update_data.model_dump(exclude_unset=True)

    if not changes:
        raise ValueError("At least one field must be provided.")

    for field in ("title", "category", "amount", "currency", "expense_date"):
        if field in changes and changes[field] is None:
            raise ValueError(f"{field} cannot be null.")

    if "project_id" in changes:
        _validate_project(db, organization_id, changes["project_id"])

    for field, value in changes.items():
        setattr(expense, field, value)

    try:
        db.commit()
        db.refresh(expense)
    except Exception:
        db.rollback()
        raise

    return expense


def void_expense(
    db: Session,
    expense: Expense,
) -> Expense:
    """Void an expense without deleting its financial record."""

    if expense.status != "recorded":
        raise ValueError("Only recorded expenses can be voided.")

    expense.status = "voided"

    try:
        db.commit()
        db.refresh(expense)
    except Exception:
        db.rollback()
        raise

    return expense
