from decimal import ROUND_HALF_UP, Decimal
from uuid import UUID, uuid4

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.client import Client
from app.models.invoice import Invoice
from app.models.invoice_item import InvoiceItem
from app.models.organization_membership import OrganizationMembership
from app.schemas.business_event import BusinessEvent
from app.schemas.invoice import InvoiceCreate, InvoiceItemCreate, InvoiceUpdate
from app.services.event_trigger_service import dispatch_business_event

CENT = Decimal("0.01")


def _money(value: Decimal) -> Decimal:
    """Round a monetary value to two decimal places."""

    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def _calculate_line_total(
    quantity: Decimal,
    unit_price: Decimal,
) -> Decimal:
    """Calculate a line item's monetary total."""

    return _money(quantity * unit_price)


def _calculate_subtotal(
    items: list[InvoiceItemCreate],
) -> Decimal:
    """Calculate an invoice subtotal from its line items."""

    return _money(
        sum(
            (_calculate_line_total(item.quantity, item.unit_price) for item in items),
            Decimal("0.00"),
        )
    )


def _validate_client(
    db: Session,
    organization_id: UUID,
    client_id: UUID,
) -> None:
    """Ensure the selected client belongs to the organization."""

    statement = select(Client.id).where(
        Client.id == client_id,
        Client.organization_id == organization_id,
    )

    if db.scalar(statement) is None:
        raise ValueError("Client does not belong to this organization.")


def _validate_created_by(
    db: Session,
    organization_id: UUID,
    user_id: UUID,
) -> None:
    """Ensure the invoice creator is an active organization member."""

    statement = select(OrganizationMembership.id).where(
        OrganizationMembership.organization_id == organization_id,
        OrganizationMembership.user_id == user_id,
        OrganizationMembership.is_active.is_(True),
    )

    if db.scalar(statement) is None:
        raise ValueError("Invoice creator is not an active organization member.")


def create_invoice(
    db: Session,
    organization_id: UUID,
    user_id: UUID,
    invoice_data: InvoiceCreate,
) -> Invoice:
    """Create a draft invoice with calculated totals."""
    _validate_client(db, organization_id, invoice_data.client_id)
    _validate_created_by(db, organization_id, user_id)

    subtotal = _calculate_subtotal(invoice_data.items)
    tax_amount = _money(invoice_data.tax_amount)
    total_amount = _money(subtotal + tax_amount)

    invoice = Invoice(
        organization_id=organization_id,
        client_id=invoice_data.client_id,
        invoice_number=(f"INV-{invoice_data.issue_date:%Y%m%d}-{uuid4().hex[:8].upper()}"),
        issue_date=invoice_data.issue_date,
        due_date=invoice_data.due_date,
        subtotal=subtotal,
        tax_amount=tax_amount,
        total_amount=total_amount,
        amount_paid=Decimal("0.00"),
        currency=invoice_data.currency,
        status="draft",
        notes=invoice_data.notes,
        created_by=user_id,
    )

    try:
        db.add(invoice)
        db.flush()

        db.add_all(
            [
                InvoiceItem(
                    invoice_id=invoice.id,
                    description=item.description,
                    quantity=item.quantity,
                    unit_price=item.unit_price,
                    line_total=_calculate_line_total(
                        item.quantity,
                        item.unit_price,
                    ),
                )
                for item in invoice_data.items
            ]
        )

        db.flush()
        dispatch_business_event(
            db,
            BusinessEvent(
                event_id=f"invoice.created:{invoice.id}",
                event_type="invoice.created",
                organization_id=organization_id,
                payload={
                    "invoice_id": str(invoice.id),
                    "client_id": str(invoice.client_id),
                    "invoice_number": invoice.invoice_number,
                    "currency": invoice.currency,
                    "total_amount": str(invoice.total_amount),
                    "status": invoice.status,
                },
            ),
            commit=False,
        )

        db.commit()
        db.refresh(invoice)
        return invoice

    except Exception:
        db.rollback()
        raise


def update_invoice(
    db: Session,
    organization_id: UUID,
    invoice_id: UUID,
    invoice_data: InvoiceUpdate,
) -> Invoice:
    """Update a draft invoice and recalculate its totals."""

    invoice = get_invoice(db, organization_id, invoice_id)

    if invoice is None:
        raise LookupError("Invoice not found.")

    if invoice.status != "draft":
        raise ValueError("Only draft invoices can be updated.")

    update_data = invoice_data.model_dump(exclude_unset=True)

    client_id = update_data.get("client_id", invoice.client_id)
    issue_date = update_data.get("issue_date", invoice.issue_date)
    due_date = update_data.get("due_date", invoice.due_date)
    tax_amount = _money(update_data.get("tax_amount", invoice.tax_amount))

    if due_date < issue_date:
        raise ValueError("Due date cannot be earlier than issue date.")

    _validate_client(db, organization_id, client_id)

    try:
        invoice.client_id = client_id
        invoice.issue_date = issue_date
        invoice.due_date = due_date
        invoice.tax_amount = tax_amount

        if "currency" in update_data:
            invoice.currency = update_data["currency"]

        if "notes" in update_data:
            invoice.notes = update_data["notes"]

        if "items" in update_data:
            items = [
                item if isinstance(item, InvoiceItemCreate) else InvoiceItemCreate(**item)
                for item in update_data["items"]
            ]

            if not items:
                raise ValueError("An invoice must contain at least one item.")

            subtotal = _calculate_subtotal(items)

            db.query(InvoiceItem).filter(InvoiceItem.invoice_id == invoice.id).delete(
                synchronize_session=False
            )

            db.add_all(
                [
                    InvoiceItem(
                        invoice_id=invoice.id,
                        description=item.description,
                        quantity=item.quantity,
                        unit_price=item.unit_price,
                        line_total=_calculate_line_total(
                            item.quantity,
                            item.unit_price,
                        ),
                    )
                    for item in items
                ]
            )

            invoice.subtotal = subtotal

        invoice.total_amount = _money(invoice.subtotal + invoice.tax_amount)

        db.commit()
        db.refresh(invoice)
        return invoice

    except Exception:
        db.rollback()
        raise


def send_invoice(
    db: Session,
    organization_id: UUID,
    invoice_id: UUID,
) -> Invoice:
    """Issue a draft invoice by changing its status to sent."""

    statement = (
        select(Invoice)
        .where(
            Invoice.id == invoice_id,
            Invoice.organization_id == organization_id,
        )
        .with_for_update()
    )

    invoice = db.scalar(statement)

    if invoice is None:
        raise LookupError("Invoice not found.")

    if invoice.status != "draft":
        raise ValueError("Only draft invoices can be sent.")

    try:
        invoice.status = "sent"

        db.commit()
        db.refresh(invoice)

        return invoice

    except Exception:
        db.rollback()
        raise


def get_invoice(
    db: Session,
    organization_id: UUID,
    invoice_id: UUID,
) -> Invoice | None:
    """Retrieve an invoice belonging to an organization."""

    statement = select(Invoice).where(
        Invoice.id == invoice_id,
        Invoice.organization_id == organization_id,
    )

    return db.scalar(statement)


def list_invoices(
    db: Session,
    organization_id: UUID,
    skip: int = 0,
    limit: int = 20,
    status: str | None = None,
    client_id: UUID | None = None,
    search: str | None = None,
) -> tuple[list[Invoice], int]:
    """Retrieve paginated invoices with optional filters."""

    filters = [Invoice.organization_id == organization_id]

    if status:
        filters.append(Invoice.status == status)

    if client_id:
        filters.append(Invoice.client_id == client_id)

    if search:
        filters.append(Invoice.invoice_number.ilike(f"%{search.strip()}%"))

    count_statement = select(func.count()).select_from(Invoice).where(*filters)

    total = db.scalar(count_statement) or 0

    statement = (
        select(Invoice)
        .where(*filters)
        .order_by(Invoice.created_at.desc())
        .offset(skip)
        .limit(limit)
    )

    invoices = list(db.scalars(statement).all())

    return invoices, total


def get_invoice_items(
    db: Session,
    invoice_id: UUID,
) -> list[InvoiceItem]:
    """Retrieve all line items belonging to an invoice."""

    statement = (
        select(InvoiceItem).where(InvoiceItem.invoice_id == invoice_id).order_by(InvoiceItem.id)
    )

    return list(db.scalars(statement).all())
