from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.dependencies import require_roles
from app.api.v1.auth import get_current_user
from app.core.database import get_db
from app.models.user import User
from app.schemas.payment import (
    PaymentCreate,
    PaymentListResponse,
    PaymentResponse,
)
from app.services import payment_service

router = APIRouter(prefix="/payments", tags=["Payments"])

DatabaseSession = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[User, Depends(get_current_user)]
CreatePaymentMembership = Depends(require_roles("owner", "admin", "manager"))
ReadPaymentMembership = Depends(require_roles("owner", "admin", "manager", "staff"))


@router.post(
    "",
    response_model=PaymentResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_payment(
    payment_data: PaymentCreate,
    db: DatabaseSession,
    current_user: CurrentUser,
    membership=CreatePaymentMembership,
):
    try:
        return payment_service.create_payment(
            db=db,
            organization_id=membership.organization_id,
            user_id=current_user.id,
            payment_data=payment_data,
        )
    except LookupError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc
    except IntegrityError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Payment could not be recorded.",
        ) from exc


@router.get("", response_model=PaymentListResponse)
def list_payments(
    db: DatabaseSession,
    membership=ReadPaymentMembership,
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=20, ge=1, le=100),
    invoice_id: UUID | None = None,
    payment_method: str | None = None,
):
    payments, total = payment_service.list_payments(
        db=db,
        organization_id=membership.organization_id,
        skip=skip,
        limit=limit,
        invoice_id=invoice_id,
        payment_method=payment_method,
    )

    return PaymentListResponse(
        items=payments,
        total=total,
        skip=skip,
        limit=limit,
    )


@router.get("/{payment_id}", response_model=PaymentResponse)
def get_payment(
    payment_id: UUID,
    db: DatabaseSession,
    membership=ReadPaymentMembership,
):
    payment = payment_service.get_payment(
        db=db,
        organization_id=membership.organization_id,
        payment_id=payment_id,
    )

    if payment is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Payment not found.",
        )

    return payment
