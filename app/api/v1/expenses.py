from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.dependencies import require_roles
from app.core.database import get_db
from app.models.organization_membership import OrganizationMembership
from app.schemas.expense import (
    ExpenseCreate,
    ExpenseListResponse,
    ExpenseResponse,
    ExpenseUpdate,
)
from app.services import expense_service

router = APIRouter(
    prefix="/expenses",
    tags=["Expenses"],
)

DatabaseSession = Annotated[Session, Depends(get_db)]


@router.post(
    "",
    response_model=ExpenseResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_expense(
    expense_data: ExpenseCreate,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager")),
    ],
    db: DatabaseSession,
):
    """Record an expense within the selected organization."""

    try:
        return expense_service.create_expense(
            db,
            membership.organization_id,
            membership.user_id,
            expense_data,
        )

    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc

    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to create expense due to a data conflict.",
        ) from exc


@router.get(
    "",
    response_model=ExpenseListResponse,
)
def get_expenses(
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager", "staff")),
    ],
    db: DatabaseSession,
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=20, ge=1, le=100),
    search: str | None = Query(default=None, max_length=50),
    category: str | None = Query(default=None, max_length=50),
    expense_status: str | None = Query(
        default=None,
        alias="status",
        pattern="^(recorded|voided)$",
    ),
):
    """Return paginated expenses belonging to the selected organization."""

    expenses, total = expense_service.list_expenses(
        db,
        membership.organization_id,
        skip=skip,
        limit=limit,
        search=search,
        expense_category=category,
        expense_status=expense_status,
    )

    return {
        "items": expenses,
        "total": total,
        "skip": skip,
        "limit": limit,
    }


@router.get(
    "/{expense_id}",
    response_model=ExpenseResponse,
)
def get_expense(
    expense_id: UUID,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager", "staff")),
    ],
    db: DatabaseSession,
):
    """Retrieve an expense belonging to the selected organization."""

    expense = expense_service.get_expense(
        db,
        membership.organization_id,
        expense_id,
    )

    if expense is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Expense not found.",
        )

    return expense


@router.put(
    "/{expense_id}",
    response_model=ExpenseResponse,
)
def update_expense(
    expense_id: UUID,
    expense_data: ExpenseUpdate,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager")),
    ],
    db: DatabaseSession,
):
    """Update a recorded expense belonging to the selected organization."""

    expense = expense_service.get_expense(
        db,
        membership.organization_id,
        expense_id,
    )

    if expense is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Expense not found.",
        )

    try:
        return expense_service.update_expense(
            db,
            expense,
            expense_data,
            membership.organization_id,
        )

    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc

    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to update expense due to a data conflict.",
        ) from exc


@router.post(
    "/{expense_id}/void",
    response_model=ExpenseResponse,
)
def void_expense(
    expense_id: UUID,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager")),
    ],
    db: DatabaseSession,
):
    """Void an expense without deleting its financial record."""

    expense = expense_service.get_expense(
        db,
        membership.organization_id,
        expense_id,
    )

    if expense is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Expense not found.",
        )

    try:
        return expense_service.void_expense(db, expense)

    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc

    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to void expense due to a data conflict.",
        ) from exc
