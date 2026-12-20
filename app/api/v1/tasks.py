from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.dependencies import require_roles
from app.api.v1.auth import get_current_user
from app.core.database import get_db
from app.models.organization_membership import OrganizationMembership
from app.models.user import User
from app.schemas.task import (
    TaskCreate,
    TaskListResponse,
    TaskResponse,
    TaskUpdate,
)
from app.services import task_service

router = APIRouter(
    prefix="/tasks",
    tags=["Tasks"],
)

DatabaseSession = Annotated[Session, Depends(get_db)]


@router.post(
    "",
    response_model=TaskResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_task(
    task_data: TaskCreate,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager")),
    ],
    current_user: Annotated[User, Depends(get_current_user)],
    db: DatabaseSession,
):
    """Create a task within the selected organization's project."""

    try:
        return task_service.create_task(
            db,
            membership.organization_id,
            current_user.id,
            task_data,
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
            detail="Unable to create task due to a data conflict.",
        ) from exc


@router.get(
    "",
    response_model=TaskListResponse,
)
def get_tasks(
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager", "staff")),
    ],
    db: DatabaseSession,
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=20, ge=1, le=100),
    search: str | None = Query(default=None, max_length=150),
    task_status: str | None = Query(
        default=None,
        alias="status",
        pattern="^(todo|in_progress|review|completed|cancelled)$",
    ),
    project_id: UUID | None = None,
):
    """Return paginated tasks belonging to the selected organization."""

    tasks, total = task_service.list_tasks(
        db,
        membership.organization_id,
        skip,
        limit,
        search,
        task_status,
        project_id,
    )

    return {
        "items": tasks,
        "total": total,
        "skip": skip,
        "limit": limit,
    }


@router.get(
    "/{task_id}",
    response_model=TaskResponse,
)
def get_task(
    task_id: UUID,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager", "staff")),
    ],
    db: DatabaseSession,
):
    """Retrieve a task belonging to the selected organization."""

    task = task_service.get_task(
        db,
        membership.organization_id,
        task_id,
    )

    if task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found.",
        )

    return task


@router.patch(
    "/{task_id}",
    response_model=TaskResponse,
)
def update_task(
    task_id: UUID,
    update_data: TaskUpdate,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager")),
    ],
    db: DatabaseSession,
):
    """Update a task as an owner, administrator, or manager."""

    task = task_service.get_task(
        db,
        membership.organization_id,
        task_id,
    )

    if task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found.",
        )

    if not update_data.model_dump(exclude_unset=True):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="At least one field must be provided.",
        )

    try:
        return task_service.update_task(
            db,
            task,
            update_data,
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
            detail="Unable to update task due to a data conflict.",
        ) from exc


@router.delete(
    "/{task_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_task(
    task_id: UUID,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin")),
    ],
    db: DatabaseSession,
):
    """Delete a task as an owner or administrator."""

    task = task_service.get_task(
        db,
        membership.organization_id,
        task_id,
    )

    if task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found.",
        )

    try:
        task_service.delete_task(db, task)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to delete task due to a data conflict.",
        ) from exc

    return None
