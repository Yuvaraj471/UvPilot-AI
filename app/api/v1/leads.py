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
from app.schemas.client import ClientResponse
from app.schemas.lead import (
    LeadCreate,
    LeadListResponse,
    LeadResponse,
    LeadUpdate,
)
from app.services import lead_service

router = APIRouter(
    prefix="/leads",
    tags=["Leads"],
)

DatabaseSession = Annotated[Session, Depends(get_db)]


@router.post(
    "",
    response_model=LeadResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_lead(
    lead_data: LeadCreate,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager")),
    ],
    current_user: Annotated[User, Depends(get_current_user)],
    db: DatabaseSession,
):
    """Create a lead within the selected organization."""

    try:
        return lead_service.create_lead(
            db,
            membership.organization_id,
            current_user.id,
            lead_data,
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
            detail="Unable to create lead due to a data conflict.",
        ) from exc


@router.get(
    "",
    response_model=LeadListResponse,
)
def get_leads(
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager", "staff")),
    ],
    db: DatabaseSession,
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=20, ge=1, le=100),
    search: str | None = Query(default=None, max_length=150),
    lead_status: str | None = Query(
        default=None,
        alias="status",
        pattern="^(new|contacted|qualified|lost|converted)$",
    ),
):
    """Return paginated leads belonging to the selected organization."""

    leads, total = lead_service.list_leads(
        db,
        membership.organization_id,
        skip,
        limit,
        search,
        lead_status,
    )

    return {
        "items": leads,
        "total": total,
        "skip": skip,
        "limit": limit,
    }


@router.get(
    "/{lead_id}",
    response_model=LeadResponse,
)
def get_lead(
    lead_id: UUID,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager", "staff")),
    ],
    db: DatabaseSession,
):
    """Retrieve a lead belonging to the selected organization."""

    lead = lead_service.get_lead(
        db,
        membership.organization_id,
        lead_id,
    )

    if lead is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Lead not found.",
        )

    return lead


@router.post(
    "/{lead_id}/convert",
    response_model=ClientResponse,
    status_code=status.HTTP_201_CREATED,
)
def convert_lead_to_client(
    lead_id: UUID,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager")),
    ],
    db: DatabaseSession,
):
    """Convert a lead into a client."""

    lead = lead_service.get_lead(
        db,
        membership.organization_id,
        lead_id,
    )

    if lead is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Lead not found.",
        )

    try:
        return lead_service.convert_lead_to_client(db, lead)

    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc

    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to convert lead due to a data conflict.",
        ) from exc


@router.patch(
    "/{lead_id}",
    response_model=LeadResponse,
)
def update_lead(
    lead_id: UUID,
    update_data: LeadUpdate,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager")),
    ],
    db: DatabaseSession,
):
    """Update a lead as an owner, administrator, or manager."""

    lead = lead_service.get_lead(
        db,
        membership.organization_id,
        lead_id,
    )

    if lead is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Lead not found.",
        )

    if not update_data.model_dump(exclude_unset=True):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="At least one field must be provided.",
        )

    try:
        return lead_service.update_lead(
            db,
            lead,
            update_data,
            membership.organization_id,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to update lead due to a data conflict.",
        ) from exc


@router.delete(
    "/{lead_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_lead(
    lead_id: UUID,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin")),
    ],
    db: DatabaseSession,
):
    """Delete a lead as an owner or administrator."""

    lead = lead_service.get_lead(
        db,
        membership.organization_id,
        lead_id,
    )

    if lead is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Lead not found.",
        )

    try:
        lead_service.delete_lead(db, lead)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to delete lead due to a data conflict.",
        ) from exc

    return None
