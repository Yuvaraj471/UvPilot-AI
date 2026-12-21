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
from app.schemas.invoice import (
    InvoiceCreate,
    InvoiceItemResponse,
    InvoiceListResponse,
    InvoiceResponse,
    InvoiceUpdate,
)
from app.services import invoice_service

router = APIRouter(
    prefix="/invoices",
    tags=["Invoices"],
)

DatabaseSession = Annotated[Session, Depends(get_db)]


def _build_invoice_response(
    db: Session,
    invoice,
) -> InvoiceResponse:
    """Build an invoice response including its line items."""

    response = InvoiceResponse.model_validate(invoice)

    items = invoice_service.get_invoice_items(db, invoice.id)

    return response.model_copy(
        update={"items": [InvoiceItemResponse.model_validate(item) for item in items]}
    )


@router.post(
    "",
    response_model=InvoiceResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_invoice(
    invoice_data: InvoiceCreate,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager")),
    ],
    current_user: Annotated[User, Depends(get_current_user)],
    db: DatabaseSession,
):
    """Create an invoice within the selected organization."""

    try:
        invoice = invoice_service.create_invoice(
            db,
            membership.organization_id,
            current_user.id,
            invoice_data,
        )

        return _build_invoice_response(db, invoice)

    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc

    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to create invoice due to a data conflict.",
        ) from exc


@router.get(
    "",
    response_model=InvoiceListResponse,
)
def get_invoices(
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager", "staff")),
    ],
    db: DatabaseSession,
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=20, ge=1, le=100),
    search: str | None = Query(default=None, max_length=50),
    invoice_status: str | None = Query(
        default=None,
        alias="status",
        pattern="^(draft|sent|partially_paid|paid|cancelled)$",
    ),
    client_id: UUID | None = None,
):
    """Return paginated invoices belonging to the selected organization."""

    invoices, total = invoice_service.list_invoices(
        db,
        membership.organization_id,
        skip=skip,
        limit=limit,
        status=invoice_status,
        client_id=client_id,
        search=search,
    )

    return {
        "items": [_build_invoice_response(db, invoice) for invoice in invoices],
        "total": total,
        "skip": skip,
        "limit": limit,
    }


@router.get(
    "/{invoice_id}",
    response_model=InvoiceResponse,
)
def get_invoice(
    invoice_id: UUID,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager", "staff")),
    ],
    db: DatabaseSession,
):
    """Retrieve an invoice belonging to the selected organization."""

    invoice = invoice_service.get_invoice(
        db,
        membership.organization_id,
        invoice_id,
    )

    if invoice is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invoice not found.",
        )

    return _build_invoice_response(db, invoice)


@router.post(
    "/{invoice_id}/send",
    response_model=InvoiceResponse,
)
def send_invoice(
    invoice_id: UUID,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager")),
    ],
    db: DatabaseSession,
):
    """Issue a draft invoice belonging to the selected organization."""

    try:
        invoice = invoice_service.send_invoice(
            db,
            membership.organization_id,
            invoice_id,
        )

        return _build_invoice_response(db, invoice)

    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc

    except LookupError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc


@router.put(
    "/{invoice_id}",
    response_model=InvoiceResponse,
)
def update_invoice(
    invoice_id: UUID,
    invoice_data: InvoiceUpdate,
    membership: Annotated[
        OrganizationMembership,
        Depends(require_roles("owner", "admin", "manager")),
    ],
    db: DatabaseSession,
):
    """Update a draft invoice belonging to the selected organization."""

    try:
        invoice = invoice_service.update_invoice(
            db,
            membership.organization_id,
            invoice_id,
            invoice_data,
        )

        return _build_invoice_response(db, invoice)

    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc

    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to update invoice due to a data conflict.",
        ) from exc

    except LookupError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
