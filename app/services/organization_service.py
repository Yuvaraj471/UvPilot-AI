from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.organization import Organization
from app.models.organization_membership import OrganizationMembership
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


def create_organization_with_owner(
    db: Session,
    organization_data: OrganizationCreate,
    user_id: UUID,
) -> Organization:
    """Create an organization and assign its creator as owner atomically."""

    organization = Organization(**organization_data.model_dump())

    try:
        db.add(organization)
        db.flush()

        membership = OrganizationMembership(
            user_id=user_id,
            organization_id=organization.id,
            role="owner",
        )

        db.add(membership)
        db.commit()
        db.refresh(organization)

    except Exception:
        db.rollback()
        raise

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
    user_id: UUID,
    skip: int = 0,
    limit: int = 20,
) -> tuple[list[Organization], int]:
    """Return active organizations belonging to the user's active memberships."""

    membership_filter = (
        select(OrganizationMembership.organization_id)
        .where(
            OrganizationMembership.user_id == user_id,
            OrganizationMembership.is_active.is_(True),
        )
        .scalar_subquery()
    )

    filters = (
        Organization.is_active.is_(True),
        Organization.id.in_(membership_filter),
    )

    items_statement = (
        select(Organization)
        .where(*filters)
        .order_by(Organization.created_at.desc())
        .offset(skip)
        .limit(limit)
    )

    count_statement = select(func.count()).select_from(Organization).where(*filters)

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
