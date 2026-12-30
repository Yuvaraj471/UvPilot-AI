from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.invoice import Invoice
from app.models.organization_membership import OrganizationMembership
from app.models.payment import Payment
from app.schemas.business_event import BusinessEvent
from app.schemas.payment import PaymentCreate
from app.services.event_trigger_service import dispatch_business_event


def _validate_created_by(
    db: Session,
    organization_id: UUID,
    user_id: UUID,
) -> None:
    """Ensure the payment creator is an active organization member."""

    statement = select(OrganizationMembership.id).where(
        OrganizationMembership.organization_id == organization_id,
        OrganizationMembership.user_id == user_id,
        OrganizationMembership.is_active.is_(True),
    )

    if db.scalar(statement) is None:
        raise ValueError("Payment creator is not an active organization member.")


def get_payment(
    db: Session,
    organization_id: UUID,
    payment_id: UUID,
) -> Payment | None:
    """Retrieve a payment belonging to an organization."""

    statement = (
        select(Payment)
        .join(Invoice, Payment.invoice_id == Invoice.id)
        .where(
            Payment.id == payment_id,
            Invoice.organization_id == organization_id,
        )
    )

    return db.scalar(statement)


def list_payments(
    db: Session,
    organization_id: UUID,
    skip: int = 0,
    limit: int = 20,
    invoice_id: UUID | None = None,
    payment_method: str | None = None,
) -> tuple[list[Payment], int]:
    """Retrieve paginated payments with optional filters."""

    filters = [Invoice.organization_id == organization_id]

    if invoice_id:
        filters.append(Payment.invoice_id == invoice_id)

    if payment_method:
        filters.append(Payment.payment_method == payment_method)

    count_statement = (
        select(func.count())
        .select_from(Payment)
        .join(Invoice, Payment.invoice_id == Invoice.id)
        .where(*filters)
    )

    total = db.scalar(count_statement) or 0

    statement = (
        select(Payment)
        .join(Invoice, Payment.invoice_id == Invoice.id)
        .where(*filters)
        .order_by(Payment.payment_date.desc(), Payment.created_at.desc())
        .offset(skip)
        .limit(limit)
    )

    payments = list(db.scalars(statement).all())

    return payments, total


def create_payment(
    db: Session,
    organization_id: UUID,
    user_id: UUID,
    payment_data: PaymentCreate,
) -> Payment:
    """Record a payment and update its invoice balance atomically."""

    try:
        statement = (
            select(Invoice)
            .where(
                Invoice.id == payment_data.invoice_id,
                Invoice.organization_id == organization_id,
            )
            .with_for_update()
        )

        invoice = db.scalar(statement)

        if invoice is None:
            raise LookupError("Invoice not found.")

        if invoice.status not in {"sent", "partially_paid"}:
            raise ValueError(
                "Payments can only be recorded against sent or partially paid invoices."
            )

        _validate_created_by(db, organization_id, user_id)

        outstanding_balance = invoice.total_amount - invoice.amount_paid

        if payment_data.amount > outstanding_balance:
            raise ValueError("Payment exceeds the outstanding invoice balance.")

        payment = Payment(
            invoice_id=invoice.id,
            amount=payment_data.amount,
            payment_date=payment_data.payment_date,
            payment_method=payment_data.payment_method,
            transaction_reference=payment_data.transaction_reference,
            notes=payment_data.notes,
            created_by=user_id,
        )

        db.add(payment)

        invoice.amount_paid += payment_data.amount

        if invoice.amount_paid == invoice.total_amount:
            invoice.status = "paid"
        else:
            invoice.status = "partially_paid"

        db.flush()
        dispatch_business_event(
            db,
            BusinessEvent(
                event_id=f"payment.received:{payment.id}",
                event_type="payment.received",
                organization_id=organization_id,
                payload={
                    "payment_id": str(payment.id),
                    "invoice_id": str(invoice.id),
                    "amount": str(payment.amount),
                    "currency": invoice.currency,
                    "payment_method": payment.payment_method,
                    "invoice_status": invoice.status,
                },
            ),
            commit=False,
        )

        db.commit()
        db.refresh(payment)

        return payment

    except Exception:
        db.rollback()
        raise
