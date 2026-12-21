from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.core.database import Base
from app.models.expense import Expense
from app.models.organization import Organization
from app.models.organization_membership import OrganizationMembership
from app.models.project import Project
from app.models.user import User
from app.schemas.expense import ExpenseCreate, ExpenseUpdate
from app.services.expense_service import (
    create_expense,
    get_expense,
    list_expenses,
    update_expense,
    void_expense,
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
def expense_context(test_db):
    """Create an organization, owner, and project for expense tests."""

    db = test_db()

    organization = Organization(
        name="Expense Test Store",
        email="expense-store@example.com",
    )
    user = User(
        email="expense-owner@example.com",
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

    project = Project(
        organization_id=organization.id,
        name="Test Project",
        created_by=user.id,
    )

    db.add_all([membership, project])
    db.commit()

    context = {
        "organization_id": organization.id,
        "user_id": user.id,
        "project_id": project.id,
    }

    db.close()
    return context


def _expense_data(
    project_id=None,
    title="Office Supplies",
    category="Operations",
    amount="1500.00",
):
    return ExpenseCreate(
        title=title,
        description="Monthly office supplies",
        category=category,
        amount=Decimal(amount),
        currency="INR",
        expense_date=date(2026, 12, 20),
        project_id=project_id,
    )


def test_create_expense_success(test_db, expense_context):
    db = test_db()

    try:
        expense = create_expense(
            db,
            expense_context["organization_id"],
            expense_context["user_id"],
            _expense_data(expense_context["project_id"]),
        )

        assert expense.title == "Office Supplies"
        assert expense.amount == Decimal("1500.00")
        assert expense.currency == "INR"
        assert expense.status == "recorded"
        assert expense.project_id == expense_context["project_id"]
        assert expense.created_by == expense_context["user_id"]

    finally:
        db.close()


def test_create_expense_without_project(test_db, expense_context):
    db = test_db()

    try:
        expense = create_expense(
            db,
            expense_context["organization_id"],
            expense_context["user_id"],
            _expense_data(),
        )

        assert expense.project_id is None
        assert expense.status == "recorded"

    finally:
        db.close()


def test_create_expense_rejects_project_from_another_organization(
    test_db,
    expense_context,
):
    db = test_db()

    other_organization = Organization(
        name="Other Store",
        email="other-store@example.com",
    )
    other_project_owner = User(
        email="other-owner@example.com",
        is_email_verified=True,
        is_active=True,
    )

    db.add_all([other_organization, other_project_owner])
    db.flush()

    other_project = Project(
        organization_id=other_organization.id,
        name="Other Project",
        created_by=other_project_owner.id,
    )

    db.add(other_project)
    db.commit()

    try:
        with pytest.raises(ValueError, match="Project does not belong"):
            create_expense(
                db,
                expense_context["organization_id"],
                expense_context["user_id"],
                _expense_data(other_project.id),
            )

    finally:
        db.close()


def test_create_expense_rejects_inactive_membership(
    test_db,
    expense_context,
):
    db = test_db()

    membership = (
        db.query(OrganizationMembership)
        .filter_by(
            organization_id=expense_context["organization_id"],
            user_id=expense_context["user_id"],
        )
        .first()
    )

    membership.is_active = False
    db.commit()

    try:
        with pytest.raises(ValueError, match="active organization member"):
            create_expense(
                db,
                expense_context["organization_id"],
                expense_context["user_id"],
                _expense_data(),
            )

    finally:
        db.close()


def test_get_expense_success(test_db, expense_context):
    db = test_db()

    try:
        expense = create_expense(
            db,
            expense_context["organization_id"],
            expense_context["user_id"],
            _expense_data(),
        )

        result = get_expense(
            db,
            expense_context["organization_id"],
            expense.id,
        )

        assert result is not None
        assert result.id == expense.id

    finally:
        db.close()


def test_get_expense_rejects_another_organization(test_db, expense_context):
    db = test_db()

    try:
        expense = create_expense(
            db,
            expense_context["organization_id"],
            expense_context["user_id"],
            _expense_data(),
        )

        result = get_expense(
            db,
            Organization().id,
            expense.id,
        )

        assert result is None

    finally:
        db.close()


def test_list_expenses_with_pagination(test_db, expense_context):
    db = test_db()

    try:
        for index in range(3):
            create_expense(
                db,
                expense_context["organization_id"],
                expense_context["user_id"],
                _expense_data(title=f"Expense {index}"),
            )

        items, total = list_expenses(
            db,
            expense_context["organization_id"],
            skip=0,
            limit=2,
        )

        assert len(items) == 2
        assert total == 3

    finally:
        db.close()


def test_list_expenses_with_search(test_db, expense_context):
    db = test_db()

    try:
        create_expense(
            db,
            expense_context["organization_id"],
            expense_context["user_id"],
            _expense_data(title="Laptop Purchase"),
        )

        create_expense(
            db,
            expense_context["organization_id"],
            expense_context["user_id"],
            _expense_data(title="Office Furniture"),
        )

        items, total = list_expenses(
            db,
            expense_context["organization_id"],
            search="Laptop",
        )

        assert total == 1
        assert items[0].title == "Laptop Purchase"

    finally:
        db.close()


def test_list_expenses_with_category_filter(test_db, expense_context):
    db = test_db()

    try:
        create_expense(
            db,
            expense_context["organization_id"],
            expense_context["user_id"],
            _expense_data(category="Travel"),
        )

        create_expense(
            db,
            expense_context["organization_id"],
            expense_context["user_id"],
            _expense_data(category="Operations"),
        )

        items, total = list_expenses(
            db,
            expense_context["organization_id"],
            expense_category="Travel",
        )

        assert total == 1
        assert items[0].category == "Travel"

    finally:
        db.close()


def test_list_expenses_with_status_filter(test_db, expense_context):
    db = test_db()

    try:
        expense = create_expense(
            db,
            expense_context["organization_id"],
            expense_context["user_id"],
            _expense_data(),
        )

        void_expense(db, expense)

        create_expense(
            db,
            expense_context["organization_id"],
            expense_context["user_id"],
            _expense_data(title="Another Expense"),
        )

        items, total = list_expenses(
            db,
            expense_context["organization_id"],
            expense_status="voided",
        )

        assert total == 1
        assert items[0].status == "voided"

    finally:
        db.close()


def test_update_expense_success(test_db, expense_context):
    db = test_db()

    try:
        expense = create_expense(
            db,
            expense_context["organization_id"],
            expense_context["user_id"],
            _expense_data(),
        )

        updated = update_expense(
            db,
            expense,
            ExpenseUpdate(
                title="Updated Office Supplies",
                amount=Decimal("2000.00"),
            ),
            expense_context["organization_id"],
        )

        assert updated.title == "Updated Office Supplies"
        assert updated.amount == Decimal("2000.00")

    finally:
        db.close()


def test_update_expense_can_clear_project(test_db, expense_context):
    db = test_db()

    try:
        expense = create_expense(
            db,
            expense_context["organization_id"],
            expense_context["user_id"],
            _expense_data(expense_context["project_id"]),
        )

        updated = update_expense(
            db,
            expense,
            ExpenseUpdate(project_id=None),
            expense_context["organization_id"],
        )

        assert updated.project_id is None

    finally:
        db.close()


def test_update_expense_rejects_empty_changes(test_db, expense_context):
    db = test_db()

    try:
        expense = create_expense(
            db,
            expense_context["organization_id"],
            expense_context["user_id"],
            _expense_data(),
        )

        with pytest.raises(ValueError, match="At least one field"):
            update_expense(
                db,
                expense,
                ExpenseUpdate(),
                expense_context["organization_id"],
            )

    finally:
        db.close()


def test_update_expense_rejects_null_required_field(test_db, expense_context):
    db = test_db()

    try:
        expense = create_expense(
            db,
            expense_context["organization_id"],
            expense_context["user_id"],
            _expense_data(),
        )

        with pytest.raises(ValueError, match="title cannot be null"):
            update_expense(
                db,
                expense,
                ExpenseUpdate.model_construct(title=None),
                expense_context["organization_id"],
            )

    finally:
        db.close()


def test_update_expense_rejects_voided_expense(test_db, expense_context):
    db = test_db()

    try:
        expense = create_expense(
            db,
            expense_context["organization_id"],
            expense_context["user_id"],
            _expense_data(),
        )

        void_expense(db, expense)

        with pytest.raises(ValueError, match="Only recorded expenses"):
            update_expense(
                db,
                expense,
                ExpenseUpdate(title="Updated Expense"),
                expense_context["organization_id"],
            )

    finally:
        db.close()


def test_void_expense_success(test_db, expense_context):
    db = test_db()

    try:
        expense = create_expense(
            db,
            expense_context["organization_id"],
            expense_context["user_id"],
            _expense_data(),
        )

        voided = void_expense(db, expense)

        assert voided.status == "voided"

        stored = db.get(Expense, expense.id)
        assert stored is not None
        assert stored.status == "voided"

    finally:
        db.close()


def test_void_expense_rejects_already_voided_expense(test_db, expense_context):
    db = test_db()

    try:
        expense = create_expense(
            db,
            expense_context["organization_id"],
            expense_context["user_id"],
            _expense_data(),
        )

        void_expense(db, expense)

        with pytest.raises(ValueError, match="Only recorded expenses"):
            void_expense(db, expense)

    finally:
        db.close()
