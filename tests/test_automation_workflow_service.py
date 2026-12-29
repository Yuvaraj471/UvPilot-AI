import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.core.database import Base
from app.models.automation_execution import AutomationExecution
from app.models.automation_workflow import AutomationWorkflow
from app.models.organization import Organization
from app.models.organization_membership import OrganizationMembership
from app.models.user import User
from app.schemas.automation_workflow import (
    AutomationWorkflowCreate,
    AutomationWorkflowUpdate,
)
from app.services.automation_workflow_service import (
    create_automation_workflow,
    get_automation_workflow,
    list_automation_workflows,
    set_automation_workflow_active,
    update_automation_workflow,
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
def automation_context(test_db):
    """Create an organization, owner, and active membership."""

    db = test_db()

    organization = Organization(
        name="Automation Test Store",
        email="automation-store@example.com",
    )
    user = User(
        email="automation-owner@example.com",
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

    db.add(membership)
    db.commit()

    context = {
        "organization_id": organization.id,
        "user_id": user.id,
    }

    db.close()
    return context


VALID_NOTIFICATION_CONFIG = {
    "action": "send_notification",
    "recipient_type": "organization",
    "subject": "Lead follow-up",
    "message": "A new lead is ready for follow-up.",
}


def _workflow_data(
    name="Lead Follow-up",
    trigger_type="manual",
):
    trigger_config = (
        {
            "frequency": "daily",
            "timezone": "Asia/Kolkata",
            "time": "09:00",
        }
        if trigger_type == "scheduled"
        else {"event": "lead.created"}
    )

    return AutomationWorkflowCreate(
        name=name,
        description="Follow up with new leads.",
        trigger_type=trigger_type,
        trigger_config=trigger_config,
        workflow_config=VALID_NOTIFICATION_CONFIG.copy(),
    )


def _create_workflow(db, context, name="Lead Follow-up", trigger_type="manual"):
    return create_automation_workflow(
        db,
        context["organization_id"],
        context["user_id"],
        _workflow_data(name, trigger_type),
    )


def test_create_automation_workflow_success(test_db, automation_context):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)

        assert workflow.name == "Lead Follow-up"
        assert workflow.trigger_type == "manual"
        assert workflow.organization_id == automation_context["organization_id"]
        assert workflow.created_by == automation_context["user_id"]
        assert workflow.is_active is True

    finally:
        db.close()


def test_create_automation_workflow_rejects_inactive_membership(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        membership = (
            db.query(OrganizationMembership)
            .filter_by(
                organization_id=automation_context["organization_id"],
                user_id=automation_context["user_id"],
            )
            .first()
        )

        membership.is_active = False
        db.commit()

        with pytest.raises(ValueError, match="active organization member"):
            _create_workflow(db, automation_context)

        assert db.query(AutomationWorkflow).count() == 0

    finally:
        db.close()


def test_get_automation_workflow_success(test_db, automation_context):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)

        result = get_automation_workflow(
            db,
            automation_context["organization_id"],
            workflow.id,
        )

        assert result is not None
        assert result.id == workflow.id

    finally:
        db.close()


def test_get_automation_workflow_rejects_another_organization(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)

        other_organization = Organization(
            name="Other Store",
            email="other-automation-store@example.com",
        )

        db.add(other_organization)
        db.commit()

        result = get_automation_workflow(
            db,
            other_organization.id,
            workflow.id,
        )

        assert result is None

    finally:
        db.close()


def test_list_automation_workflows_with_pagination(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        for index in range(3):
            _create_workflow(
                db,
                automation_context,
                name=f"Workflow {index}",
            )

        items, total = list_automation_workflows(
            db,
            automation_context["organization_id"],
            skip=0,
            limit=2,
        )

        assert len(items) == 2
        assert total == 3

    finally:
        db.close()


def test_list_automation_workflows_with_search(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        _create_workflow(db, automation_context, name="Lead Follow-up")
        _create_workflow(db, automation_context, name="Invoice Reminder")

        items, total = list_automation_workflows(
            db,
            automation_context["organization_id"],
            search="Lead",
        )

        assert total == 1
        assert items[0].name == "Lead Follow-up"

    finally:
        db.close()


def test_list_automation_workflows_with_trigger_type_filter(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        _create_workflow(
            db,
            automation_context,
            name="Manual Workflow",
            trigger_type="manual",
        )
        _create_workflow(
            db,
            automation_context,
            name="Scheduled Workflow",
            trigger_type="scheduled",
        )

        items, total = list_automation_workflows(
            db,
            automation_context["organization_id"],
            trigger_type="scheduled",
        )

        assert total == 1
        assert items[0].trigger_type == "scheduled"

    finally:
        db.close()


def test_list_automation_workflows_with_active_filter(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)

        set_automation_workflow_active(
            db,
            workflow,
            automation_context["organization_id"],
            False,
        )

        items, total = list_automation_workflows(
            db,
            automation_context["organization_id"],
            is_active=False,
        )

        assert total == 1
        assert items[0].is_active is False

    finally:
        db.close()


def test_list_automation_workflows_excludes_another_organization(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        _create_workflow(db, automation_context)

        other_organization = Organization(
            name="Other Store",
            email="other-list-automation@example.com",
        )

        db.add(other_organization)
        db.commit()

        items, total = list_automation_workflows(
            db,
            other_organization.id,
        )

        assert items == []
        assert total == 0

    finally:
        db.close()


def test_update_automation_workflow_success(test_db, automation_context):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)

        updated = update_automation_workflow(
            db,
            workflow,
            AutomationWorkflowUpdate(
                name="Updated Lead Follow-up",
                description="Updated workflow description.",
            ),
            automation_context["organization_id"],
        )

        assert updated.name == "Updated Lead Follow-up"
        assert updated.description == "Updated workflow description."

    finally:
        db.close()


def test_update_automation_workflow_rejects_null_name(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)

        with pytest.raises(ValueError, match="name cannot be null"):
            update_automation_workflow(
                db,
                workflow,
                AutomationWorkflowUpdate(name=None),
                automation_context["organization_id"],
            )

        assert workflow.name == "Lead Follow-up"

    finally:
        db.close()


@pytest.mark.parametrize(
    "invalid_config",
    [
        {},
        {"action": ""},
        {"action": "   "},
        {"action": "unsupported_action"},
        {"action": "read_business_data", "extra": "not_allowed"},
        {"action": "send_notification", "recipient": "someone@example.com"},
    ],
)
def test_create_automation_workflow_rejects_invalid_action(
    test_db,
    automation_context,
    invalid_config,
):
    db = test_db()

    try:
        workflow_data = AutomationWorkflowCreate(
            name="Invalid Action Workflow",
            trigger_type="manual",
            trigger_config={},
            workflow_config=invalid_config,
        )

        with pytest.raises(ValueError):
            create_automation_workflow(
                db,
                automation_context["organization_id"],
                automation_context["user_id"],
                workflow_data,
            )

    finally:
        db.close()


@pytest.mark.parametrize(
    "invalid_config",
    [
        {},
        {"action": ""},
        {"action": "   "},
        {"action": "unsupported_action"},
        {"action": "read_business_data", "extra": "not_allowed"},
        {"action": "send_notification", "recipient": "someone@example.com"},
    ],
)
def test_update_automation_workflow_rejects_invalid_action(
    test_db,
    automation_context,
    invalid_config,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)

        with pytest.raises(ValueError):
            update_automation_workflow(
                db,
                workflow,
                AutomationWorkflowUpdate(workflow_config=invalid_config),
                automation_context["organization_id"],
            )

        assert workflow.workflow_config == VALID_NOTIFICATION_CONFIG

    finally:
        db.close()


def test_create_and_update_workflow_normalize_action_whitespace(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow_data = AutomationWorkflowCreate(
            name="Normalized Action Workflow",
            trigger_type="manual",
            trigger_config={},
            workflow_config={"action": "  read_business_data  "},
        )
        workflow = create_automation_workflow(
            db,
            automation_context["organization_id"],
            automation_context["user_id"],
            workflow_data,
        )
        assert workflow.workflow_config == {"action": "read_business_data"}

        updated = update_automation_workflow(
            db,
            workflow,
            AutomationWorkflowUpdate(
                workflow_config={
                    **VALID_NOTIFICATION_CONFIG,
                    "action": " send_notification ",
                }
            ),
            automation_context["organization_id"],
        )
        assert updated.workflow_config == VALID_NOTIFICATION_CONFIG
    finally:
        db.close()


def test_update_automation_workflow_rejects_another_organization(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)

        other_organization = Organization(
            name="Other Store",
            email="other-update-automation@example.com",
        )

        db.add(other_organization)
        db.commit()

        with pytest.raises(ValueError, match="does not belong"):
            update_automation_workflow(
                db,
                workflow,
                AutomationWorkflowUpdate(name="Unauthorized Update"),
                other_organization.id,
            )

    finally:
        db.close()


def test_set_automation_workflow_active_preserves_execution_history(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)

        execution = AutomationExecution(
            organization_id=automation_context["organization_id"],
            workflow_id=workflow.id,
            status="completed",
            input_data={"lead_id": "lead-001"},
            output_data={"result": "success"},
        )

        db.add(execution)
        db.commit()

        set_automation_workflow_active(
            db,
            workflow,
            automation_context["organization_id"],
            False,
        )

        saved_execution = db.get(AutomationExecution, execution.id)

        assert workflow.is_active is False
        assert saved_execution is not None
        assert saved_execution.status == "completed"

    finally:
        db.close()


def test_set_automation_workflow_active_rejects_another_organization(
    test_db,
    automation_context,
):
    db = test_db()

    try:
        workflow = _create_workflow(db, automation_context)

        other_organization = Organization(
            name="Other Store",
            email="other-toggle-automation@example.com",
        )

        db.add(other_organization)
        db.commit()

        with pytest.raises(ValueError, match="does not belong"):
            set_automation_workflow_active(
                db,
                workflow,
                other_organization.id,
                False,
            )

        assert workflow.is_active is True

    finally:
        db.close()
