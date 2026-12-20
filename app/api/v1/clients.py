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
from app.schemas.client import (
    ClientCreate,
    ClientListResponse,
    ClientResponse,
    ClientUpdate,
)
from app.services import client_service

router = APIRouter(
    prefix="/clients",
    tags=["Clients"],
)

DatabaseSession = Annotated[Session, Depends(get_db)]


@router.post(
    "",
    response_model=ClientResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_client(
    client_data: ClientCreate,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager")),
    ],
    current_user: Annotated[User, Depends(get_current_user)],
    db: DatabaseSession,
):
    """Create a client within the selected organization."""

    try:
        return client_service.create_client(
            db,
            membership.organization_id,
            current_user.id,
            client_data,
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
            detail="Unable to create client due to a data conflict.",
        ) from exc


@router.get(
    "",
    response_model=ClientListResponse,
)
def get_clients(
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager", "staff")),
    ],
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=20, ge=1, le=100),
    search: str | None = Query(default=None, max_length=150),
    db: DatabaseSession = None,
):
    """Return paginated clients belonging to the selected organization."""

    clients, total = client_service.list_clients(
        db,
        membership.organization_id,
        skip,
        limit,
        search,
    )

    return {
        "items": clients,
        "total": total,
        "skip": skip,
        "limit": limit,
    }


@router.get(
    "/{client_id}",
    response_model=ClientResponse,
)
def get_client(
    client_id: UUID,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager", "staff")),
    ],
    db: DatabaseSession = None,
):
    """Retrieve a client belonging to the selected organization."""

    client = client_service.get_client(
        db,
        membership.organization_id,
        client_id,
    )

    if client is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Client not found.",
        )

    return client


@router.patch(
    "/{client_id}",
    response_model=ClientResponse,
)
def update_client(
    client_id: UUID,
    update_data: ClientUpdate,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager")),
    ],
    db: DatabaseSession = None,
):
    """Update a client as an owner, administrator, or manager."""

    client = client_service.get_client(
        db,
        membership.organization_id,
        client_id,
    )

    if client is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Client not found.",
        )

    if not update_data.model_dump(exclude_unset=True):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="At least one field must be provided.",
        )

    try:
        return client_service.update_client(
            db,
            client,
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
            detail="Unable to update client due to a data conflict.",
        ) from exc


@router.delete(
    "/{client_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_client(
    client_id: UUID,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin")),
    ],
    db: DatabaseSession = None,
):
    """Delete a client as an owner or administrator."""

    client = client_service.get_client(
        db,
        membership.organization_id,
        client_id,
    )

    if client is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Client not found.",
        )

    try:
        client_service.delete_client(db, client)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to delete client because it is referenced by another record.",
        ) from exc

    return None
