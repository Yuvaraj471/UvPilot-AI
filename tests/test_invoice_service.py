from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.core.database import Base
from app.models.client import Client
from app.models.invoice_item import InvoiceItem
from app.models.organization import Organization
from app.models.organization_membership import OrganizationMembership
from app.models.user import User
from app.schemas.invoice import InvoiceCreate, InvoiceItemCreate, InvoiceUpdate
from app.services.invoice_service import (
    _calculate_line_total,
    _calculate_subtotal,
    _money,
    create_invoice,
    get_invoice,
    get_invoice_items,
    list_invoices,
    update_invoice,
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
def invoice_context(test_db):
    """Create an organization, owner, and client for invoice tests."""
    db = test_db()

    organization = Organization(
        name="Invoice Test Store",
        email="invoice-store@example.com",
    )
    user = User(
        email="invoice-owner@example.com",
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
        name="Test Customer",
        created_by=user.id,
    )

    db.add_all([membership, client])
    db.commit()

    context = {
        "organization_id": organization.id,
        "user_id": user.id,
        "client_id": client.id,
    }

    db.close()
    return context


def test_money_rounds_to_two_decimal_places():
    assert _money(Decimal("10.126")) == Decimal("10.13")


def test_calculate_line_total():
    result = _calculate_line_total(
        Decimal("1.250"),
        Decimal("10.10"),
    )

    assert result == Decimal("12.63")


def test_calculate_subtotal():
    items = [
        InvoiceItemCreate(
            description="Development",
            quantity=Decimal("2"),
            unit_price=Decimal("100.00"),
        ),
        InvoiceItemCreate(
            description="Maintenance",
            quantity=Decimal("1"),
            unit_price=Decimal("50.00"),
        ),
    ]

    assert _calculate_subtotal(items) == Decimal("250.00")


def test_create_invoice_success(test_db, invoice_context):
    db = test_db()

    invoice_data = InvoiceCreate(
        client_id=invoice_context["client_id"],
        issue_date=date(2026, 12, 20),
        due_date=date(2027, 1, 20),
        tax_amount=Decimal("18.00"),
        currency="INR",
        items=[
            InvoiceItemCreate(
                description="Development",
                quantity=Decimal("2"),
                unit_price=Decimal("100.00"),
            ),
            InvoiceItemCreate(
                description="Maintenance",
                quantity=Decimal("1"),
                unit_price=Decimal("50.00"),
            ),
        ],
    )

    try:
        invoice = create_invoice(
            db,
            invoice_context["organization_id"],
            invoice_context["user_id"],
            invoice_data,
        )

        assert invoice.status == "draft"
        assert invoice.subtotal == Decimal("250.00")
        assert invoice.tax_amount == Decimal("18.00")
        assert invoice.total_amount == Decimal("268.00")
        assert invoice.amount_paid == Decimal("0.00")
        assert invoice.currency == "INR"

        items = db.scalars(select(InvoiceItem).where(InvoiceItem.invoice_id == invoice.id)).all()

        assert len(items) == 2
        assert sum(item.line_total for item in items) == Decimal("250.00")

    finally:
        db.close()


def test_create_invoice_rejects_client_from_another_organization(
    test_db,
    invoice_context,
):
    db = test_db()

    other_organization = Organization(
        name="Other Store",
        email="other-store@example.com",
    )
    db.add(other_organization)
    db.flush()

    other_client = Client(
        organization_id=other_organization.id,
        name="Other Customer",
        created_by=invoice_context["user_id"],
    )
    db.add(other_client)
    db.commit()

    invoice_data = InvoiceCreate(
        client_id=other_client.id,
        issue_date=date(2026, 12, 20),
        due_date=date(2027, 1, 20),
        items=[
            InvoiceItemCreate(
                description="Development",
                quantity=Decimal("1"),
                unit_price=Decimal("100.00"),
            ),
        ],
    )

    try:
        with pytest.raises(ValueError):
            create_invoice(
                db,
                invoice_context["organization_id"],
                invoice_context["user_id"],
                invoice_data,
            )
    finally:
        db.close()


def test_create_invoice_rejects_inactive_membership(
    test_db,
    invoice_context,
):
    db = test_db()

    membership = (
        db.query(OrganizationMembership)
        .filter_by(
            organization_id=invoice_context["organization_id"],
            user_id=invoice_context["user_id"],
        )
        .first()
    )

    membership.is_active = False
    db.commit()

    invoice_data = InvoiceCreate(
        client_id=invoice_context["client_id"],
        issue_date=date(2026, 12, 20),
        due_date=date(2027, 1, 20),
        items=[
            InvoiceItemCreate(
                description="Development",
                quantity=Decimal("1"),
                unit_price=Decimal("100.00"),
            ),
        ],
    )

    try:
        with pytest.raises(ValueError):
            create_invoice(
                db,
                invoice_context["organization_id"],
                invoice_context["user_id"],
                invoice_data,
            )
    finally:
        db.close()


def test_get_invoice_success(test_db, invoice_context):
    db = test_db()

    invoice_data = InvoiceCreate(
        client_id=invoice_context["client_id"],
        issue_date=date(2026, 12, 21),
        due_date=date(2027, 1, 21),
        items=[
            InvoiceItemCreate(
                description="Website Development",
                quantity=Decimal("1"),
                unit_price=Decimal("1000.00"),
            ),
        ],
    )

    try:
        created_invoice = create_invoice(
            db,
            invoice_context["organization_id"],
            invoice_context["user_id"],
            invoice_data,
        )

        retrieved_invoice = get_invoice(
            db,
            invoice_context["organization_id"],
            created_invoice.id,
        )

        assert retrieved_invoice is not None
        assert retrieved_invoice.id == created_invoice.id
        assert retrieved_invoice.invoice_number == created_invoice.invoice_number

    finally:
        db.close()


def test_get_invoice_rejects_another_organization(
    test_db,
    invoice_context,
):
    db = test_db()

    invoice_data = InvoiceCreate(
        client_id=invoice_context["client_id"],
        issue_date=date(2026, 12, 21),
        due_date=date(2027, 1, 21),
        items=[
            InvoiceItemCreate(
                description="Development",
                quantity=Decimal("1"),
                unit_price=Decimal("500.00"),
            ),
        ],
    )

    try:
        invoice = create_invoice(
            db,
            invoice_context["organization_id"],
            invoice_context["user_id"],
            invoice_data,
        )

        other_organization = Organization(
            name="Another Organization",
            email="another-org@example.com",
        )
        db.add(other_organization)
        db.commit()

        result = get_invoice(
            db,
            other_organization.id,
            invoice.id,
        )

        assert result is None

    finally:
        db.close()


def test_get_invoice_items_success(test_db, invoice_context):
    db = test_db()

    invoice_data = InvoiceCreate(
        client_id=invoice_context["client_id"],
        issue_date=date(2026, 12, 21),
        due_date=date(2027, 1, 21),
        items=[
            InvoiceItemCreate(
                description="Website Development",
                quantity=Decimal("2"),
                unit_price=Decimal("1000.00"),
            ),
            InvoiceItemCreate(
                description="Maintenance",
                quantity=Decimal("1"),
                unit_price=Decimal("500.00"),
            ),
        ],
    )

    try:
        invoice = create_invoice(
            db,
            invoice_context["organization_id"],
            invoice_context["user_id"],
            invoice_data,
        )

        items = get_invoice_items(db, invoice.id)

        assert len(items) == 2
        assert {item.description for item in items} == {
            "Website Development",
            "Maintenance",
        }

    finally:
        db.close()


def test_list_invoices_success(test_db, invoice_context):
    db = test_db()

    try:
        for amount in ["1000.00", "2000.00", "3000.00"]:
            invoice_data = InvoiceCreate(
                client_id=invoice_context["client_id"],
                issue_date=date(2026, 12, 21),
                due_date=date(2027, 1, 21),
                items=[
                    InvoiceItemCreate(
                        description="Development",
                        quantity=Decimal("1"),
                        unit_price=Decimal(amount),
                    ),
                ],
            )

            create_invoice(
                db,
                invoice_context["organization_id"],
                invoice_context["user_id"],
                invoice_data,
            )

        invoices, total = list_invoices(
            db,
            invoice_context["organization_id"],
        )

        assert len(invoices) == 3
        assert total == 3
        assert all(
            invoice.organization_id == invoice_context["organization_id"] for invoice in invoices
        )

    finally:
        db.close()


def test_list_invoices_pagination(test_db, invoice_context):
    db = test_db()

    try:
        for amount in ["1000.00", "2000.00", "3000.00"]:
            invoice_data = InvoiceCreate(
                client_id=invoice_context["client_id"],
                issue_date=date(2026, 12, 21),
                due_date=date(2027, 1, 21),
                items=[
                    InvoiceItemCreate(
                        description="Development",
                        quantity=Decimal("1"),
                        unit_price=Decimal(amount),
                    ),
                ],
            )

            create_invoice(
                db,
                invoice_context["organization_id"],
                invoice_context["user_id"],
                invoice_data,
            )

        invoices, total = list_invoices(
            db,
            invoice_context["organization_id"],
            skip=1,
            limit=1,
        )

        assert len(invoices) == 1
        assert total == 3

    finally:
        db.close()


def test_list_invoices_status_filter(test_db, invoice_context):
    db = test_db()

    try:
        invoice_data = InvoiceCreate(
            client_id=invoice_context["client_id"],
            issue_date=date(2026, 12, 21),
            due_date=date(2027, 1, 21),
            items=[
                InvoiceItemCreate(
                    description="Development",
                    quantity=Decimal("1"),
                    unit_price=Decimal("1000.00"),
                ),
            ],
        )

        invoice = create_invoice(
            db,
            invoice_context["organization_id"],
            invoice_context["user_id"],
            invoice_data,
        )

        invoice.status = "sent"
        db.commit()

        invoices, total = list_invoices(
            db,
            invoice_context["organization_id"],
            status="sent",
        )

        assert total == 1
        assert len(invoices) == 1
        assert invoices[0].id == invoice.id

    finally:
        db.close()


def test_list_invoices_client_filter(test_db, invoice_context):
    db = test_db()

    try:
        invoice_data = InvoiceCreate(
            client_id=invoice_context["client_id"],
            issue_date=date(2026, 12, 21),
            due_date=date(2027, 1, 21),
            items=[
                InvoiceItemCreate(
                    description="Development",
                    quantity=Decimal("1"),
                    unit_price=Decimal("1000.00"),
                ),
            ],
        )

        invoice = create_invoice(
            db,
            invoice_context["organization_id"],
            invoice_context["user_id"],
            invoice_data,
        )

        invoices, total = list_invoices(
            db,
            invoice_context["organization_id"],
            client_id=invoice_context["client_id"],
        )

        assert total == 1
        assert len(invoices) == 1
        assert invoices[0].id == invoice.id

    finally:
        db.close()


def test_list_invoices_search(test_db, invoice_context):
    db = test_db()

    try:
        invoice_data = InvoiceCreate(
            client_id=invoice_context["client_id"],
            issue_date=date(2026, 12, 21),
            due_date=date(2027, 1, 21),
            items=[
                InvoiceItemCreate(
                    description="Development",
                    quantity=Decimal("1"),
                    unit_price=Decimal("1000.00"),
                ),
            ],
        )

        invoice = create_invoice(
            db,
            invoice_context["organization_id"],
            invoice_context["user_id"],
            invoice_data,
        )

        invoices, total = list_invoices(
            db,
            invoice_context["organization_id"],
            search=invoice.invoice_number[-8:],
        )

        assert total == 1
        assert len(invoices) == 1
        assert invoices[0].id == invoice.id

    finally:
        db.close()


def test_update_invoice_details_success(test_db, invoice_context):
    db = test_db()

    try:
        invoice = create_invoice(
            db,
            invoice_context["organization_id"],
            invoice_context["user_id"],
            InvoiceCreate(
                client_id=invoice_context["client_id"],
                issue_date=date(2026, 12, 20),
                due_date=date(2027, 1, 20),
                items=[
                    InvoiceItemCreate(
                        description="Development",
                        quantity=Decimal("1"),
                        unit_price=Decimal("1000.00"),
                    ),
                ],
            ),
        )

        updated_invoice = update_invoice(
            db,
            invoice_context["organization_id"],
            invoice.id,
            InvoiceUpdate(notes="Updated invoice notes"),
        )

        assert updated_invoice.notes == "Updated invoice notes"
        assert updated_invoice.status == "draft"
        assert updated_invoice.total_amount == Decimal("1000.00")

    finally:
        db.close()


def test_update_invoice_replaces_items_and_recalculates_totals(
    test_db,
    invoice_context,
):
    db = test_db()

    try:
        invoice = create_invoice(
            db,
            invoice_context["organization_id"],
            invoice_context["user_id"],
            InvoiceCreate(
                client_id=invoice_context["client_id"],
                issue_date=date(2026, 12, 20),
                due_date=date(2027, 1, 20),
                tax_amount=Decimal("50.00"),
                items=[
                    InvoiceItemCreate(
                        description="Old Service",
                        quantity=Decimal("1"),
                        unit_price=Decimal("500.00"),
                    ),
                ],
            ),
        )

        updated_invoice = update_invoice(
            db,
            invoice_context["organization_id"],
            invoice.id,
            InvoiceUpdate(
                items=[
                    InvoiceItemCreate(
                        description="New Development",
                        quantity=Decimal("2"),
                        unit_price=Decimal("1000.00"),
                    ),
                    InvoiceItemCreate(
                        description="Maintenance",
                        quantity=Decimal("1"),
                        unit_price=Decimal("500.00"),
                    ),
                ],
            ),
        )

        items = get_invoice_items(db, invoice.id)

        assert updated_invoice.subtotal == Decimal("2500.00")
        assert updated_invoice.tax_amount == Decimal("50.00")
        assert updated_invoice.total_amount == Decimal("2550.00")
        assert len(items) == 2
        assert {item.description for item in items} == {
            "New Development",
            "Maintenance",
        }

    finally:
        db.close()


def test_update_invoice_rejects_non_draft_invoice(test_db, invoice_context):
    db = test_db()

    try:
        invoice = create_invoice(
            db,
            invoice_context["organization_id"],
            invoice_context["user_id"],
            InvoiceCreate(
                client_id=invoice_context["client_id"],
                issue_date=date(2026, 12, 20),
                due_date=date(2027, 1, 20),
                items=[
                    InvoiceItemCreate(
                        description="Development",
                        quantity=Decimal("1"),
                        unit_price=Decimal("1000.00"),
                    ),
                ],
            ),
        )

        invoice.status = "sent"
        db.commit()

        with pytest.raises(ValueError):
            update_invoice(
                db,
                invoice_context["organization_id"],
                invoice.id,
                InvoiceUpdate(notes="Should not update"),
            )

    finally:
        db.close()


def test_update_invoice_rejects_invalid_effective_date_range(
    test_db,
    invoice_context,
):
    db = test_db()

    try:
        invoice = create_invoice(
            db,
            invoice_context["organization_id"],
            invoice_context["user_id"],
            InvoiceCreate(
                client_id=invoice_context["client_id"],
                issue_date=date(2026, 12, 20),
                due_date=date(2027, 1, 20),
                items=[
                    InvoiceItemCreate(
                        description="Development",
                        quantity=Decimal("1"),
                        unit_price=Decimal("1000.00"),
                    ),
                ],
            ),
        )

        with pytest.raises(ValueError):
            update_invoice(
                db,
                invoice_context["organization_id"],
                invoice.id,
                InvoiceUpdate(issue_date=date(2027, 2, 1)),
            )

    finally:
        db.close()
