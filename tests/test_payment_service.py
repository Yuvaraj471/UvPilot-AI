from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.core.database import Base
from app.models.client import Client
from app.models.invoice import Invoice
from app.models.organization import Organization
from app.models.organization_membership import OrganizationMembership
from app.models.payment import Payment
from app.models.user import User
from app.schemas.invoice import InvoiceCreate, InvoiceItemCreate
from app.schemas.payment import PaymentCreate
from app.services.invoice_service import create_invoice, send_invoice
from app.services.payment_service import (
    create_payment,
    get_payment,
    list_payments,
)


@pytest.fixture
def test_db():
    """Create an isolated SQLite database for each test."""

    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(dbapi_connection, connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    testing_session_local = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )

    Base.metadata.create_all(bind=engine)

    yield testing_session_local

    Base.metadata.drop_all(bind=engine)
    engine.dispose()


@pytest.fixture
def payment_context(test_db):
    """Create an organization, owner, client, and sent invoice."""

    db = test_db()

    organization = Organization(
        name="Payment Test Store",
        email="payment-store@example.com",
    )
    user = User(
        email="payment-owner@example.com",
        is_email_verified=True,
        is_active=True,
    )

    db.add_all([organization, user])
    db.flush()

    membership = OrganizationMembership(
        organization_id=organization.id,
        user_id=user.id,
        role="owner",
        is_active=True,
    )

    client = Client(
        organization_id=organization.id,
        name="Payment Test Client",
        email="client@example.com",
        created_by=user.id,
    )

    db.add_all([membership, client])
    db.commit()

    invoice = create_invoice(
        db,
        organization.id,
        user.id,
        InvoiceCreate(
            client_id=client.id,
            issue_date=date(2026, 12, 20),
            due_date=date(2027, 1, 20),
            items=[
                InvoiceItemCreate(
                    description="Development Service",
                    quantity=Decimal("1"),
                    unit_price=Decimal("10000.00"),
                )
            ],
        ),
    )

    send_invoice(db, organization.id, invoice.id)

    context = {
        "organization_id": organization.id,
        "user_id": user.id,
        "invoice_id": invoice.id,
    }

    db.close()
    return context


def _payment_data(
    invoice_id,
    amount="4000.00",
    payment_method="upi",
):
    return PaymentCreate(
        invoice_id=invoice_id,
        amount=Decimal(amount),
        payment_date=date(2026, 12, 21),
        payment_method=payment_method,
        transaction_reference="TXN-001",
        notes="Test payment",
    )


def test_create_payment_success(test_db, payment_context):
    db = test_db()

    try:
        payment = create_payment(
            db,
            payment_context["organization_id"],
            payment_context["user_id"],
            _payment_data(payment_context["invoice_id"]),
        )

        invoice = db.get(Invoice, payment_context["invoice_id"])

        assert payment.amount == Decimal("4000.00")
        assert payment.payment_method == "upi"
        assert payment.created_by == payment_context["user_id"]
        assert invoice.amount_paid == Decimal("4000.00")
        assert invoice.status == "partially_paid"

    finally:
        db.close()


def test_create_payment_completes_invoice(test_db, payment_context):
    db = test_db()

    try:
        payment = create_payment(
            db,
            payment_context["organization_id"],
            payment_context["user_id"],
            _payment_data(
                payment_context["invoice_id"],
                amount="10000.00",
            ),
        )

        invoice = db.get(Invoice, payment_context["invoice_id"])

        assert payment.amount == Decimal("10000.00")
        assert invoice.amount_paid == Decimal("10000.00")
        assert invoice.status == "paid"

    finally:
        db.close()


def test_create_multiple_partial_payments(test_db, payment_context):
    db = test_db()

    try:
        first_payment = create_payment(
            db,
            payment_context["organization_id"],
            payment_context["user_id"],
            _payment_data(
                payment_context["invoice_id"],
                amount="4000.00",
            ),
        )

        second_payment = create_payment(
            db,
            payment_context["organization_id"],
            payment_context["user_id"],
            _payment_data(
                payment_context["invoice_id"],
                amount="6000.00",
            ),
        )

        invoice = db.get(Invoice, payment_context["invoice_id"])

        assert first_payment.amount == Decimal("4000.00")
        assert second_payment.amount == Decimal("6000.00")
        assert invoice.amount_paid == Decimal("10000.00")
        assert invoice.status == "paid"

    finally:
        db.close()


def test_create_payment_rejects_overpayment(test_db, payment_context):
    db = test_db()

    try:
        with pytest.raises(ValueError, match="exceeds the outstanding"):
            create_payment(
                db,
                payment_context["organization_id"],
                payment_context["user_id"],
                _payment_data(
                    payment_context["invoice_id"],
                    amount="12000.00",
                ),
            )

        invoice = db.get(Invoice, payment_context["invoice_id"])

        assert invoice.amount_paid == Decimal("0.00")
        assert invoice.status == "sent"

        assert db.query(Payment).count() == 0

    finally:
        db.close()


def test_create_payment_rejects_payment_against_draft_invoice(
    test_db,
    payment_context,
):
    db = test_db()

    try:
        invoice = db.get(Invoice, payment_context["invoice_id"])
        invoice.status = "draft"
        db.commit()

        with pytest.raises(ValueError, match="sent or partially paid"):
            create_payment(
                db,
                payment_context["organization_id"],
                payment_context["user_id"],
                _payment_data(payment_context["invoice_id"]),
            )

    finally:
        db.close()


def test_create_payment_rejects_cancelled_invoice(
    test_db,
    payment_context,
):
    db = test_db()

    try:
        invoice = db.get(Invoice, payment_context["invoice_id"])
        invoice.status = "cancelled"
        db.commit()

        with pytest.raises(ValueError, match="sent or partially paid"):
            create_payment(
                db,
                payment_context["organization_id"],
                payment_context["user_id"],
                _payment_data(payment_context["invoice_id"]),
            )

    finally:
        db.close()


def test_create_payment_rejects_invoice_from_another_organization(
    test_db,
    payment_context,
):
    db = test_db()

    try:
        other_organization = Organization(
            name="Other Store",
            email="other-payment-store@example.com",
        )

        db.add(other_organization)
        db.commit()

        with pytest.raises(LookupError, match="Invoice not found"):
            create_payment(
                db,
                other_organization.id,
                payment_context["user_id"],
                _payment_data(payment_context["invoice_id"]),
            )

    finally:
        db.close()


def test_create_payment_rejects_inactive_membership(
    test_db,
    payment_context,
):
    db = test_db()

    try:
        membership = (
            db.query(OrganizationMembership)
            .filter_by(
                organization_id=payment_context["organization_id"],
                user_id=payment_context["user_id"],
            )
            .first()
        )

        membership.is_active = False
        db.commit()

        with pytest.raises(ValueError, match="active organization member"):
            create_payment(
                db,
                payment_context["organization_id"],
                payment_context["user_id"],
                _payment_data(payment_context["invoice_id"]),
            )

    finally:
        db.close()


def test_get_payment_success(test_db, payment_context):
    db = test_db()

    try:
        payment = create_payment(
            db,
            payment_context["organization_id"],
            payment_context["user_id"],
            _payment_data(payment_context["invoice_id"]),
        )

        result = get_payment(
            db,
            payment_context["organization_id"],
            payment.id,
        )

        assert result is not None
        assert result.id == payment.id

    finally:
        db.close()


def test_get_payment_rejects_another_organization(
    test_db,
    payment_context,
):
    db = test_db()

    try:
        payment = create_payment(
            db,
            payment_context["organization_id"],
            payment_context["user_id"],
            _payment_data(payment_context["invoice_id"]),
        )

        other_organization = Organization(
            name="Other Store",
            email="other-get-payment@example.com",
        )

        db.add(other_organization)
        db.commit()

        result = get_payment(
            db,
            other_organization.id,
            payment.id,
        )

        assert result is None

    finally:
        db.close()


def test_list_payments_with_pagination(test_db, payment_context):
    db = test_db()

    try:
        for _ in range(3):
            create_payment(
                db,
                payment_context["organization_id"],
                payment_context["user_id"],
                _payment_data(
                    payment_context["invoice_id"],
                    amount="1000.00",
                ),
            )

        items, total = list_payments(
            db,
            payment_context["organization_id"],
            skip=0,
            limit=2,
        )

        assert len(items) == 2
        assert total == 3

    finally:
        db.close()


def test_list_payments_with_invoice_filter(test_db, payment_context):
    db = test_db()

    try:
        create_payment(
            db,
            payment_context["organization_id"],
            payment_context["user_id"],
            _payment_data(
                payment_context["invoice_id"],
                amount="1000.00",
            ),
        )

        items, total = list_payments(
            db,
            payment_context["organization_id"],
            invoice_id=payment_context["invoice_id"],
        )

        assert total == 1
        assert items[0].invoice_id == payment_context["invoice_id"]

    finally:
        db.close()


def test_list_payments_with_method_filter(test_db, payment_context):
    db = test_db()

    try:
        create_payment(
            db,
            payment_context["organization_id"],
            payment_context["user_id"],
            _payment_data(
                payment_context["invoice_id"],
                amount="1000.00",
                payment_method="upi",
            ),
        )

        create_payment(
            db,
            payment_context["organization_id"],
            payment_context["user_id"],
            _payment_data(
                payment_context["invoice_id"],
                amount="1000.00",
                payment_method="cash",
            ),
        )

        items, total = list_payments(
            db,
            payment_context["organization_id"],
            payment_method="upi",
        )

        assert total == 1
        assert items[0].payment_method == "upi"

    finally:
        db.close()


def test_list_payments_excludes_another_organization(
    test_db,
    payment_context,
):
    db = test_db()

    try:
        create_payment(
            db,
            payment_context["organization_id"],
            payment_context["user_id"],
            _payment_data(payment_context["invoice_id"]),
        )

        other_organization = Organization(
            name="Other Store",
            email="other-list-payment@example.com",
        )

        db.add(other_organization)
        db.commit()

        items, total = list_payments(
            db,
            other_organization.id,
        )

        assert items == []
        assert total == 0

    finally:
        db.close()
