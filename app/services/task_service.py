from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.organization_membership import OrganizationMembership
from app.models.project import Project
from app.models.task import Task
from app.schemas.business_event import BusinessEvent
from app.schemas.task import TaskCreate, TaskUpdate
from app.services.event_trigger_service import dispatch_business_event


def _validate_assigned_user(
    db: Session,
    organization_id: UUID,
    assigned_to: UUID | None,
) -> None:
    """Ensure the assigned user is an active member of the organization."""

    if assigned_to is None:
        return

    statement = select(OrganizationMembership.id).where(
        OrganizationMembership.organization_id == organization_id,
        OrganizationMembership.user_id == assigned_to,
        OrganizationMembership.is_active.is_(True),
    )

    if db.scalar(statement) is None:
        raise ValueError("Assigned user is not an active organization member.")


def _validate_project(
    db: Session,
    organization_id: UUID,
    project_id: UUID,
) -> None:
    """Ensure the selected project belongs to the organization."""

    statement = select(Project.id).where(
        Project.id == project_id,
        Project.organization_id == organization_id,
    )

    if db.scalar(statement) is None:
        raise ValueError("Project does not belong to this organization.")


def create_task(
    db: Session,
    organization_id: UUID,
    user_id: UUID,
    task_data: TaskCreate,
) -> Task:
    """Create a task within an organization's project."""

    data = task_data.model_dump()

    _validate_project(db, organization_id, data["project_id"])
    _validate_assigned_user(db, organization_id, data.get("assigned_to"))

    task = Task(
        **data,
        organization_id=organization_id,
        created_by=user_id,
    )

    try:
        db.add(task)
        db.commit()
        db.refresh(task)
    except Exception:
        db.rollback()
        raise

    return task


def get_task(
    db: Session,
    organization_id: UUID,
    task_id: UUID,
) -> Task | None:
    """Retrieve a task belonging to the specified organization."""

    statement = select(Task).where(
        Task.id == task_id,
        Task.organization_id == organization_id,
    )

    return db.scalar(statement)


def list_tasks(
    db: Session,
    organization_id: UUID,
    skip: int = 0,
    limit: int = 20,
    search: str | None = None,
    task_status: str | None = None,
    project_id: UUID | None = None,
) -> tuple[list[Task], int]:
    """Return paginated tasks belonging to an organization."""

    filters = [Task.organization_id == organization_id]

    if search:
        search_term = f"%{search.strip()}%"
        filters.append(Task.title.ilike(search_term))

    if task_status:
        filters.append(Task.status == task_status)

    if project_id:
        filters.append(Task.project_id == project_id)

    items_statement = (
        select(Task).where(*filters).order_by(Task.created_at.desc()).offset(skip).limit(limit)
    )

    count_statement = select(func.count()).select_from(Task).where(*filters)

    items = list(db.scalars(items_statement).all())
    total = db.scalar(count_statement) or 0

    return items, total


def update_task(
    db: Session,
    task: Task,
    update_data: TaskUpdate,
    organization_id: UUID,
) -> Task:
    """Update an existing task."""

    changes = update_data.model_dump(exclude_unset=True)

    if "project_id" in changes:
        if changes["project_id"] is None:
            raise ValueError("Task must belong to a project.")

        _validate_project(
            db,
            organization_id,
            changes["project_id"],
        )

    if "assigned_to" in changes:
        _validate_assigned_user(
            db,
            organization_id,
            changes["assigned_to"],
        )

    previous_status = task.status

    for field, value in changes.items():
        setattr(task, field, value)

    completed_transition = previous_status != "completed" and task.status == "completed"
    completed_at_utc = datetime.now(UTC) if completed_transition else None
    if completed_at_utc is not None:
        task.updated_at = completed_at_utc

    try:
        if completed_at_utc is not None:
            db.flush()
            dispatch_business_event(
                db,
                BusinessEvent(
                    event_id=f"task.completed:{task.id}:{completed_at_utc.isoformat()}",
                    event_type="task.completed",
                    organization_id=organization_id,
                    payload={
                        "task_id": str(task.id),
                        "project_id": str(task.project_id),
                        "previous_status": previous_status,
                        "status": task.status,
                    },
                ),
                commit=False,
            )

        db.commit()
        db.refresh(task)
    except Exception:
        db.rollback()
        raise

    return task


def delete_task(
    db: Session,
    task: Task,
) -> None:
    """Permanently delete a task."""

    try:
        db.delete(task)
        db.commit()
    except Exception:
        db.rollback()
        raise
