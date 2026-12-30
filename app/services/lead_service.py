from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.client import Client
from app.models.lead import Lead
from app.models.organization_membership import OrganizationMembership
from app.schemas.business_event import BusinessEvent
from app.schemas.lead import LeadCreate, LeadUpdate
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


def create_lead(
    db: Session,
    organization_id: UUID,
    user_id: UUID,
    lead_data: LeadCreate,
) -> Lead:
    """Create a lead within an organization."""

    data = lead_data.model_dump()
    assigned_to = data.get("assigned_to")

    _validate_assigned_user(db, organization_id, assigned_to)

    lead = Lead(
        **data,
        organization_id=organization_id,
        created_by=user_id,
    )

    try:
        db.add(lead)
        db.flush()
        dispatch_business_event(
            db,
            BusinessEvent(
                event_id=f"lead.created:{lead.id}",
                event_type="lead.created",
                organization_id=organization_id,
                payload={
                    "lead_id": str(lead.id),
                    "status": lead.status,
                },
            ),
            commit=False,
        )
        db.commit()
        db.refresh(lead)
    except Exception:
        db.rollback()
        raise

    return lead


def get_lead(
    db: Session,
    organization_id: UUID,
    lead_id: UUID,
) -> Lead | None:
    """Retrieve a lead belonging to the specified organization."""

    statement = select(Lead).where(
        Lead.id == lead_id,
        Lead.organization_id == organization_id,
    )

    return db.scalar(statement)


def list_leads(
    db: Session,
    organization_id: UUID,
    skip: int = 0,
    limit: int = 20,
    search: str | None = None,
    lead_status: str | None = None,
) -> tuple[list[Lead], int]:
    """Return paginated leads belonging to an organization."""

    filters = [Lead.organization_id == organization_id]

    if search:
        search_term = f"%{search.strip()}%"
        filters.append(
            Lead.name.ilike(search_term)
            | Lead.email.ilike(search_term)
            | Lead.company.ilike(search_term)
        )

    if lead_status:
        filters.append(Lead.status == lead_status)

    items_statement = (
        select(Lead).where(*filters).order_by(Lead.created_at.desc()).offset(skip).limit(limit)
    )

    count_statement = select(func.count()).select_from(Lead).where(*filters)

    items = list(db.scalars(items_statement).all())
    total = db.scalar(count_statement) or 0

    return items, total


def update_lead(
    db: Session,
    lead: Lead,
    update_data: LeadUpdate,
    organization_id: UUID,
) -> Lead:
    """Update an existing lead without bypassing conversion rules."""

    if lead.status == "converted":
        raise ValueError("Converted leads cannot be updated.")

    changes = update_data.model_dump(exclude_unset=True)

    if "assigned_to" in changes:
        _validate_assigned_user(
            db,
            organization_id,
            changes["assigned_to"],
        )

    for field, value in changes.items():
        setattr(lead, field, value)

    try:
        db.commit()
        db.refresh(lead)
    except Exception:
        db.rollback()
        raise

    return lead


def delete_lead(
    db: Session,
    lead: Lead,
) -> None:
    """Permanently delete a lead."""

    if lead.status == "converted":
        raise ValueError("Converted leads cannot be deleted.")

    try:
        db.delete(lead)
        db.commit()
    except Exception:
        db.rollback()
        raise


def convert_lead_to_client(
    db: Session,
    lead: Lead,
) -> Client:
    """Convert a lead into a client in a single transaction."""

    if lead.status == "converted":
        raise ValueError("Lead has already been converted.")

    client = Client(
        organization_id=lead.organization_id,
        name=lead.name,
        email=lead.email,
        phone=lead.phone,
        company=lead.company,
        notes=lead.notes,
        created_by=lead.created_by,
        assigned_to=lead.assigned_to,
    )

    try:
        db.add(client)
        db.flush()

        lead.status = "converted"
        lead.converted_client_id = client.id

        dispatch_business_event(
            db,
            BusinessEvent(
                event_id=f"client.created:{client.id}",
                event_type="client.created",
                organization_id=lead.organization_id,
                payload={
                    "client_id": str(client.id),
                    "source": "lead_conversion",
                    "lead_id": str(lead.id),
                },
            ),
            commit=False,
        )

        db.commit()
        db.refresh(client)
        db.refresh(lead)

    except Exception:
        db.rollback()
        raise

    return client
