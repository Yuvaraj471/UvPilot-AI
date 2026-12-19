from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.organization import Organization
from app.schemas.organization import OrganizationCreate, OrganizationUpdate


def create_organization(
    db: Session,
    organization_data: OrganizationCreate,
) -> Organization:
    """Create and persist a new organization."""

    organization = Organization(**organization_data.model_dump())

    db.add(organization)
    db.commit()
    db.refresh(organization)

    return organization


def get_organization(
    db: Session,
    organization_id: UUID,
) -> Organization | None:
    """Retrieve an active organization by ID."""

    statement = select(Organization).where(
        Organization.id == organization_id,
        Organization.is_active.is_(True),
    )

    return db.scalar(statement)


def list_organizations(
    db: Session,
    skip: int = 0,
    limit: int = 20,
) -> tuple[list[Organization], int]:
    """Return active organizations with pagination."""

    filters = Organization.is_active.is_(True)

    items_statement = (
        select(Organization)
        .where(filters)
        .order_by(Organization.created_at.desc())
        .offset(skip)
        .limit(limit)
    )

    count_statement = select(func.count()).select_from(Organization).where(filters)

    items = list(db.scalars(items_statement).all())
    total = db.scalar(count_statement) or 0

    return items, total


def update_organization(
    db: Session,
    organization: Organization,
    update_data: OrganizationUpdate,
) -> Organization:
    """Update an existing organization."""

    changes = update_data.model_dump(exclude_unset=True)

    for field, value in changes.items():
        setattr(organization, field, value)

    db.commit()
    db.refresh(organization)

    return organization


def deactivate_organization(
    db: Session,
    organization: Organization,
) -> Organization:
    """Soft-delete an organization by deactivating it."""

    organization.is_active = False

    db.commit()
    db.refresh(organization)

    return organization
