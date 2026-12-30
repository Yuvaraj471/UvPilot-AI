from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.client import Client
from app.models.organization_membership import OrganizationMembership
from app.schemas.business_event import BusinessEvent
from app.schemas.client import ClientCreate, ClientUpdate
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


def create_client(
    db: Session,
    organization_id: UUID,
    user_id: UUID,
    client_data: ClientCreate,
) -> Client:
    """Create a client within an organization."""

    data = client_data.model_dump()
    assigned_to = data.get("assigned_to")

    _validate_assigned_user(db, organization_id, assigned_to)

    client = Client(
        **data,
        organization_id=organization_id,
        created_by=user_id,
    )

    try:
        db.add(client)
        db.flush()
        dispatch_business_event(
            db,
            BusinessEvent(
                event_id=f"client.created:{client.id}",
                event_type="client.created",
                organization_id=organization_id,
                payload={
                    "client_id": str(client.id),
                },
            ),
            commit=False,
        )
        db.commit()
        db.refresh(client)
    except Exception:
        db.rollback()
        raise

    return client


def get_client(
    db: Session,
    organization_id: UUID,
    client_id: UUID,
) -> Client | None:
    """Retrieve a client belonging to the specified organization."""

    statement = select(Client).where(
        Client.id == client_id,
        Client.organization_id == organization_id,
    )

    return db.scalar(statement)


def list_clients(
    db: Session,
    organization_id: UUID,
    skip: int = 0,
    limit: int = 20,
    search: str | None = None,
) -> tuple[list[Client], int]:
    """Return paginated clients belonging to an organization."""

    filters = [Client.organization_id == organization_id]

    if search:
        search_term = f"%{search.strip()}%"
        filters.append(
            Client.name.ilike(search_term)
            | Client.email.ilike(search_term)
            | Client.company.ilike(search_term)
        )

    items_statement = (
        select(Client).where(*filters).order_by(Client.created_at.desc()).offset(skip).limit(limit)
    )

    count_statement = select(func.count()).select_from(Client).where(*filters)

    items = list(db.scalars(items_statement).all())
    total = db.scalar(count_statement) or 0

    return items, total


def update_client(
    db: Session,
    client: Client,
    update_data: ClientUpdate,
    organization_id: UUID,
) -> Client:
    """Update an existing client."""

    changes = update_data.model_dump(exclude_unset=True)

    if "assigned_to" in changes:
        _validate_assigned_user(
            db,
            organization_id,
            changes["assigned_to"],
        )

    for field, value in changes.items():
        setattr(client, field, value)

    try:
        db.commit()
        db.refresh(client)
    except Exception:
        db.rollback()
        raise

    return client


def delete_client(
    db: Session,
    client: Client,
) -> None:
    """Permanently delete a client."""

    try:
        db.delete(client)
        db.commit()
    except Exception:
        db.rollback()
        raise
