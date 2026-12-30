from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.client import Client
from app.models.organization_membership import OrganizationMembership
from app.models.project import Project
from app.schemas.business_event import BusinessEvent
from app.schemas.project import ProjectCreate, ProjectUpdate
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


def _validate_client(
    db: Session,
    organization_id: UUID,
    client_id: UUID | None,
) -> None:
    """Ensure the selected client belongs to the organization."""

    if client_id is None:
        return

    statement = select(Client.id).where(
        Client.id == client_id,
        Client.organization_id == organization_id,
    )

    if db.scalar(statement) is None:
        raise ValueError("Client does not belong to this organization.")


def create_project(
    db: Session,
    organization_id: UUID,
    user_id: UUID,
    project_data: ProjectCreate,
) -> Project:
    """Create a project within an organization."""

    data = project_data.model_dump()

    _validate_client(db, organization_id, data.get("client_id"))
    _validate_assigned_user(db, organization_id, data.get("assigned_to"))

    project = Project(
        **data,
        organization_id=organization_id,
        created_by=user_id,
    )

    try:
        db.add(project)
        db.flush()
        dispatch_business_event(
            db,
            BusinessEvent(
                event_id=f"project.created:{project.id}",
                event_type="project.created",
                organization_id=organization_id,
                payload={
                    "project_id": str(project.id),
                    "status": project.status,
                    "priority": project.priority,
                },
            ),
            commit=False,
        )
        db.commit()
        db.refresh(project)
    except Exception:
        db.rollback()
        raise

    return project


def get_project(
    db: Session,
    organization_id: UUID,
    project_id: UUID,
) -> Project | None:
    """Retrieve a project belonging to the specified organization."""

    statement = select(Project).where(
        Project.id == project_id,
        Project.organization_id == organization_id,
    )

    return db.scalar(statement)


def list_projects(
    db: Session,
    organization_id: UUID,
    skip: int = 0,
    limit: int = 20,
    search: str | None = None,
    project_status: str | None = None,
) -> tuple[list[Project], int]:
    """Return paginated projects belonging to an organization."""

    filters = [Project.organization_id == organization_id]

    if search:
        search_term = f"%{search.strip()}%"
        filters.append(Project.name.ilike(search_term))

    if project_status:
        filters.append(Project.status == project_status)

    items_statement = (
        select(Project)
        .where(*filters)
        .order_by(Project.created_at.desc())
        .offset(skip)
        .limit(limit)
    )

    count_statement = select(func.count()).select_from(Project).where(*filters)

    items = list(db.scalars(items_statement).all())
    total = db.scalar(count_statement) or 0

    return items, total


def update_project(
    db: Session,
    project: Project,
    update_data: ProjectUpdate,
    organization_id: UUID,
) -> Project:
    """Update an existing project."""

    changes = update_data.model_dump(exclude_unset=True)

    if "client_id" in changes:
        _validate_client(db, organization_id, changes["client_id"])

    if "assigned_to" in changes:
        _validate_assigned_user(
            db,
            organization_id,
            changes["assigned_to"],
        )

    effective_start_date = changes.get("start_date", project.start_date)
    effective_due_date = changes.get("due_date", project.due_date)

    if (
        effective_start_date is not None
        and effective_due_date is not None
        and effective_due_date < effective_start_date
    ):
        raise ValueError("Project due date cannot be before its start date.")

    for field, value in changes.items():
        setattr(project, field, value)

    try:
        db.commit()
        db.refresh(project)
    except Exception:
        db.rollback()
        raise

    return project


def delete_project(
    db: Session,
    project: Project,
) -> None:
    """Permanently delete a project and its associated tasks."""

    try:
        db.delete(project)
        db.commit()
    except Exception:
        db.rollback()
        raise
