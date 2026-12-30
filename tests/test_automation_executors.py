import json
import smtplib
import ssl
from dataclasses import FrozenInstanceError
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any
from unittest.mock import Mock
from uuid import UUID, uuid4

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.exc import OperationalError, ProgrammingError
from sqlalchemy.exc import TimeoutError as SQLAlchemyTimeoutError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
import app.services.automation_executors as executors_module
from app.core.database import Base
from app.models.lead import Lead
from app.models.organization import Organization
from app.models.organization_membership import OrganizationMembership
from app.models.user import User
from app.schemas.analytics import (
    BusinessAnalyticsResponse,
    FinancialMetric,
    LeadAnalyticsResponse,
    ProjectAnalyticsResponse,
    TaskAnalyticsResponse,
)
from app.schemas.automation_action import ACTION_CONFIG_SCHEMAS, MAX_ACTION_NAME_LENGTH
from app.services.automation_executors import (
    DEFAULT_ANALYTICS_WINDOW_DAYS,
    MAX_ERROR_CODE_LENGTH,
    MAX_ERROR_MESSAGE_LENGTH,
    MAX_NOTIFICATION_MESSAGE_LENGTH,
    MAX_NOTIFICATION_SUBJECT_LENGTH,
    MAX_RESULT_MESSAGE_LENGTH,
    ActionExecutor,
    ActionExecutorRegistry,
    AutomationExecutionError,
    ExecutionContext,
    ExecutionResult,
    NotificationDeliveryService,
    PermanentExecutionError,
    ReadBusinessDataExecutor,
    RetryableExecutionError,
    SendNotificationExecutor,
    SmtpNotificationDeliveryService,
    UnimplementedReadBusinessDataExecutor,
    UnimplementedSendNotificationExecutor,
    build_default_executor_registry,
    build_notification_message_id,
)


class _DummyExecutor:
    """Minimal synchronous executor used to test registry and protocol behavior."""

    def __init__(self, action_name: str = "read_business_data") -> None:
        self.action_name = action_name

    def execute(
        self,
        context: ExecutionContext,
        action_config: dict[str, Any],
    ) -> ExecutionResult:
        return ExecutionResult(
            message=f"Executed {self.action_name}",
            data={"organization_id": str(context.organization_id), "action": action_config},
        )


def _make_context(**overrides: Any) -> ExecutionContext:
    defaults: dict[str, Any] = {
        "execution_id": uuid4(),
        "organization_id": uuid4(),
        "workflow_id": uuid4(),
        "requested_by": uuid4(),
        "attempt_number": 1,
    }
    defaults.update(overrides)
    return ExecutionContext(**defaults)


def test_executor_protocol_accepts_conforming_implementations():
    dummy = _DummyExecutor()
    read_placeholder = UnimplementedReadBusinessDataExecutor()
    notify_placeholder = UnimplementedSendNotificationExecutor()

    assert isinstance(dummy, ActionExecutor)
    assert isinstance(read_placeholder, ActionExecutor)
    assert isinstance(notify_placeholder, ActionExecutor)
    assert not isinstance(object(), ActionExecutor)


def test_execution_context_constructs_with_expected_types_and_immutability():
    execution_id = uuid4()
    organization_id = uuid4()
    workflow_id = uuid4()
    requested_by = uuid4()

    context = ExecutionContext(
        execution_id=execution_id,
        organization_id=organization_id,
        workflow_id=workflow_id,
        requested_by=requested_by,
        attempt_number=2,
    )

    assert isinstance(context.execution_id, UUID)
    assert isinstance(context.organization_id, UUID)
    assert isinstance(context.workflow_id, UUID)
    assert isinstance(context.requested_by, UUID)
    assert context.attempt_number == 2

    with pytest.raises(FrozenInstanceError):
        context.organization_id = uuid4()  # type: ignore[misc]


def test_execution_context_allows_none_requested_by_and_default_attempt():
    context = _make_context(requested_by=None)

    assert context.requested_by is None
    assert context.attempt_number == 1


@pytest.mark.parametrize(
    ("kwargs", "exc_type"),
    [
        ({"execution_id": "not-a-uuid"}, TypeError),
        ({"organization_id": "not-a-uuid"}, TypeError),
        ({"workflow_id": "not-a-uuid"}, TypeError),
        ({"requested_by": "not-a-uuid"}, TypeError),
        ({"attempt_number": True}, TypeError),
        ({"attempt_number": "1"}, TypeError),
        ({"attempt_number": 0}, ValueError),
        ({"attempt_number": -1}, ValueError),
    ],
)
def test_execution_context_rejects_invalid_fields(kwargs, exc_type):
    with pytest.raises(exc_type):
        _make_context(**kwargs)


def test_execution_result_constructs_with_defaults_and_copies_data():
    default_result = ExecutionResult(message="  Completed successfully.  ")

    assert default_result.success is True
    assert default_result.message == "Completed successfully."
    assert default_result.data == {}

    source_data = {"summary": {"count": 3}}
    result_with_data = ExecutionResult(message="Read summary.", data=source_data)
    source_data["summary"]["count"] = 999

    assert result_with_data.data == {"summary": {"count": 3}}


@pytest.mark.parametrize(
    ("kwargs", "exc_type"),
    [
        ({"message": ""}, ValueError),
        ({"message": "   "}, ValueError),
        ({"message": "x" * (MAX_RESULT_MESSAGE_LENGTH + 1)}, ValueError),
        ({"message": 123}, TypeError),
        ({"message": "ok", "success": "yes"}, TypeError),
        ({"message": "ok", "data": ["not", "a", "dict"]}, TypeError),
        ({"message": "ok", "data": {1: "bad-key"}}, ValueError),
    ],
)
def test_execution_result_rejects_invalid_fields(kwargs, exc_type):
    with pytest.raises(exc_type):
        ExecutionResult(**kwargs)


def test_error_hierarchy_classification_and_messages():
    base_err = AutomationExecutionError("  Base failure.  ", code="  base_error  ")
    retry_err = RetryableExecutionError("Temporary timeout.", code="timeout")
    perm_err = PermanentExecutionError("Invalid configuration.", code="invalid_config")

    assert base_err.retryable is False
    assert base_err.message == "Base failure."
    assert base_err.code == "base_error"
    assert str(base_err) == "Base failure."

    assert isinstance(retry_err, AutomationExecutionError)
    assert retry_err.retryable is True
    assert str(retry_err) == "Temporary timeout."

    assert isinstance(perm_err, AutomationExecutionError)
    assert perm_err.retryable is False
    assert str(perm_err) == "Invalid configuration."


@pytest.mark.parametrize(
    ("message", "code", "exc_type"),
    [
        ("", None, ValueError),
        ("   ", None, ValueError),
        ("x" * (MAX_ERROR_MESSAGE_LENGTH + 1), None, ValueError),
        (123, None, TypeError),
        ("Safe message", "", ValueError),
        ("Safe message", "c" * (MAX_ERROR_CODE_LENGTH + 1), ValueError),
        ("Safe message", 42, TypeError),
    ],
)
def test_execution_errors_validate_safe_message_and_code(message, code, exc_type):
    with pytest.raises(exc_type):
        PermanentExecutionError(message, code=code)


def test_default_registry_registers_all_supported_actions_deterministically():
    registry_a = build_default_executor_registry()
    registry_b = build_default_executor_registry()

    expected_actions = tuple(sorted(ACTION_CONFIG_SCHEMAS))
    assert expected_actions == ("qualify_lead_ai", "read_business_data", "send_notification")
    assert registry_a.list_actions() == expected_actions
    assert registry_b.list_actions() == expected_actions
    assert "read_business_data" in registry_a
    assert "send_notification" in registry_a
    assert "unknown_action" not in registry_a

    # Registries must be isolated instances.
    assert registry_a is not registry_b
    assert registry_a.get("read_business_data") is not registry_b.get("read_business_data")


def test_registry_lookup_returns_registered_executor_and_handles_whitespace():
    registry = build_default_executor_registry()

    read_executor = registry.get("read_business_data")
    notify_executor = registry.get("  send_notification  ")

    assert isinstance(read_executor, ReadBusinessDataExecutor)
    assert isinstance(notify_executor, SendNotificationExecutor)
    assert read_executor.action_name == "read_business_data"
    assert notify_executor.action_name == "send_notification"


def test_registry_rejects_duplicate_and_invalid_registrations():
    registry = ActionExecutorRegistry()
    registry.register(_DummyExecutor("read_business_data"))

    with pytest.raises(ValueError, match="already registered"):
        registry.register(_DummyExecutor("read_business_data"))

    with pytest.raises(TypeError):
        registry.register(object())  # type: ignore[arg-type]

    with pytest.raises(ValueError, match="non-empty trimmed string"):
        registry.register(_DummyExecutor(" read_business_data "))

    with pytest.raises(ValueError, match="cannot exceed"):
        registry.register(_DummyExecutor("a" * (MAX_ACTION_NAME_LENGTH + 1)))


def test_registry_rejects_missing_or_non_callable_contract_members():
    class MissingActionName:
        def execute(
            self,
            context: ExecutionContext,
            action_config: dict[str, Any],
        ) -> ExecutionResult:
            return ExecutionResult(message="ok")

    class MissingExecute:
        action_name = "custom_action"

    class WrongExecuteNotCallable:
        action_name = "custom_action"
        execute = "not_callable"

    registry = ActionExecutorRegistry()

    with pytest.raises(TypeError, match="ActionExecutor contract"):
        registry.register(MissingActionName())  # type: ignore[arg-type]

    with pytest.raises(TypeError, match="ActionExecutor contract"):
        registry.register(MissingExecute())  # type: ignore[arg-type]

    with pytest.raises(TypeError, match="callable"):
        registry.register(WrongExecuteNotCallable())  # type: ignore[arg-type]

    assert registry.list_actions() == ()


def test_registry_accepts_valid_custom_executor_and_rejects_duplicate():
    registry = ActionExecutorRegistry()
    custom = _DummyExecutor("custom_action")

    registry.register(custom)

    assert registry.list_actions() == ("custom_action",)
    assert registry.get("custom_action") is custom

    with pytest.raises(ValueError, match="already registered"):
        registry.register(_DummyExecutor("custom_action"))


def test_registry_isolation_between_instances():
    first = ActionExecutorRegistry()
    second = ActionExecutorRegistry()
    first.register(_DummyExecutor("read_business_data"))

    assert first.list_actions() == ("read_business_data",)
    assert second.list_actions() == ()


@pytest.mark.parametrize(
    "action_name",
    ["unknown_action", "", "   ", "x" * (MAX_ACTION_NAME_LENGTH + 1), 123, None],
)
def test_registry_get_fails_safely_with_permanent_error(action_name):
    registry = build_default_executor_registry()

    with pytest.raises(PermanentExecutionError) as exc_info:
        registry.get(action_name)  # type: ignore[arg-type]

    assert exc_info.value.retryable is False
    assert exc_info.value.code in {"unsupported_action", "invalid_action_name"}


def test_default_registry_send_notification_defers_delivery_safely(
    isolated_session_factory,
    monkeypatch,
):
    monkeypatch.setattr(executors_module.settings, "AUTOMATION_NOTIFICATIONS_ENABLED", False)
    smtp_mock = Mock(side_effect=AssertionError("SMTP must never be called"))
    monkeypatch.setattr(smtplib, "SMTP", smtp_mock)

    data = _notification_fixture(isolated_session_factory)
    registry = build_default_executor_registry(session_factory=isolated_session_factory)
    executor = registry.get("send_notification")

    assert isinstance(executor, SendNotificationExecutor)

    with pytest.raises(PermanentExecutionError) as exc_info:
        executor.execute(
            _make_context(organization_id=data["org_a_id"]),
            {
                "action": "send_notification",
                "recipient_type": "organization",
                "subject": "Weekly summary",
                "message": "Your report is ready.",
            },
        )

    assert exc_info.value.retryable is False
    assert exc_info.value.code == "notification_delivery_not_configured"
    assert "alpha@example.com" not in str(exc_info.value)
    smtp_mock.assert_not_called()


def test_placeholder_executor_rejects_invalid_config_without_leaking_values():
    executor = UnimplementedSendNotificationExecutor()
    context = _make_context()
    secret_marker = "do-not-leak-secret-value"

    with pytest.raises(PermanentExecutionError) as exc_info:
        executor.execute(
            context,
            {"action": "send_notification", "recipient": secret_marker},
        )

    assert exc_info.value.retryable is False
    assert exc_info.value.code == "invalid_action_config"
    assert secret_marker not in str(exc_info.value)


def test_placeholder_executor_rejects_mismatched_action_and_invalid_context():
    executor = UnimplementedReadBusinessDataExecutor()
    context = _make_context()

    with pytest.raises(PermanentExecutionError) as mismatch_exc:
        executor.execute(
            context,
            {
                "action": "send_notification",
                "recipient_type": "organization",
                "subject": "Mismatch test",
                "message": "Valid notification payload.",
            },
        )
    assert mismatch_exc.value.code == "action_mismatch"

    with pytest.raises(PermanentExecutionError) as context_exc:
        executor.execute("not-a-context", {"action": "read_business_data"})  # type: ignore[arg-type]
    assert context_exc.value.code == "invalid_execution_context"


@pytest.fixture
def isolated_session_factory():
    """Create an isolated in-memory SQLite session factory for executor tests."""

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
    try:
        yield testing_session_local
    finally:
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


def test_read_business_data_executor_returns_org_scoped_json_analytics(
    isolated_session_factory,
):
    db = isolated_session_factory()
    try:
        user = User(
            email="analytics-user@example.com",
            is_email_verified=True,
            is_active=True,
        )
        org_a = Organization(name="Org Alpha", email="alpha@example.com", is_active=True)
        org_b = Organization(name="Org Beta", email="beta@example.com", is_active=True)
        db.add_all([user, org_a, org_b])
        db.flush()

        org_a_id = org_a.id
        org_b_id = org_b.id

        db.add_all(
            [
                Lead(
                    organization_id=org_a_id,
                    created_by=user.id,
                    name="Alpha Lead 1",
                    status="converted",
                    created_at=datetime(2026, 12, 20, 12, 0, tzinfo=UTC),
                ),
                Lead(
                    organization_id=org_a_id,
                    created_by=user.id,
                    name="Alpha Lead 2",
                    status="new",
                    created_at=datetime(2026, 12, 25, 12, 0, tzinfo=UTC),
                ),
                Lead(
                    organization_id=org_b_id,
                    created_by=user.id,
                    name="Beta Lead 1",
                    status="converted",
                    created_at=datetime(2026, 12, 25, 12, 0, tzinfo=UTC),
                ),
            ]
        )
        db.commit()
    finally:
        db.close()

    fixed_now = datetime(2026, 12, 29, 10, 0, tzinfo=UTC)
    registry = build_default_executor_registry(session_factory=isolated_session_factory)
    executor = registry.get("read_business_data")
    assert isinstance(executor, ReadBusinessDataExecutor)
    assert isinstance(executor, ActionExecutor)

    # Inject a custom clock via direct instance for deterministic UTC period check.
    clocked_executor = ReadBusinessDataExecutor(
        session_factory=isolated_session_factory,
        now_provider=lambda: fixed_now,
    )
    context = _make_context(organization_id=org_a_id)
    result = clocked_executor.execute(context, {"action": "read_business_data"})

    assert result.success is True
    assert "2026-11-30 to 2026-12-29 (UTC)" in result.message
    assert result.data["period"] == {
        "start_date": "2026-11-30",
        "end_date": "2026-12-29",
        "days": DEFAULT_ANALYTICS_WINDOW_DAYS,
        "timezone": "UTC",
    }

    analytics = result.data["analytics"]
    assert analytics["organization_id"] == str(org_a_id)
    assert analytics["start_date"] == "2026-11-30"
    assert analytics["end_date"] == "2026-12-29"
    assert analytics["leads"] == {
        "total_leads": 2,
        "converted_leads": 1,
        "conversion_rate": 50.0,
    }
    assert analytics["financial"] == []

    # Verify full JSON compatibility.
    serialized = json.dumps(result.data)
    assert json.loads(serialized) == result.data


def test_read_business_data_executor_uses_trailing_30_day_utc_period(monkeypatch):
    org_id = uuid4()
    session = Mock()
    session.scalar.return_value = True
    captured_args: dict[str, Any] = {}

    def fake_get_business_analytics(*, db, organization_id, start_date, end_date):
        captured_args.update(
            {
                "db": db,
                "organization_id": organization_id,
                "start_date": start_date,
                "end_date": end_date,
            }
        )
        return BusinessAnalyticsResponse(
            organization_id=organization_id,
            start_date=start_date,
            end_date=end_date,
            financial=[
                FinancialMetric(
                    currency="INR",
                    collected_revenue=Decimal("100.50"),
                    invoiced_revenue=Decimal("150.00"),
                    outstanding_balance=Decimal("49.50"),
                    total_expenses=Decimal("25.00"),
                    net_cash_flow=Decimal("75.50"),
                )
            ],
            leads=LeadAnalyticsResponse(total_leads=2, converted_leads=1, conversion_rate=50.0),
            projects=ProjectAnalyticsResponse(
                total_projects=1, active_projects=1, completed_projects=0, overdue_projects=0
            ),
            tasks=TaskAnalyticsResponse(
                total_tasks=4, completed_tasks=2, pending_tasks=2, overdue_tasks=0
            ),
        )

    monkeypatch.setattr(executors_module, "get_business_analytics", fake_get_business_analytics)

    fixed_now = datetime(2026, 3, 15, 23, 59, tzinfo=UTC)
    executor = ReadBusinessDataExecutor(
        session_factory=lambda: session,
        now_provider=lambda: fixed_now,
    )
    result = executor.execute(
        _make_context(organization_id=org_id),
        {"action": "read_business_data"},
    )

    assert captured_args == {
        "db": session,
        "organization_id": org_id,
        "start_date": date(2026, 2, 14),
        "end_date": date(2026, 3, 15),
    }
    assert (captured_args["end_date"] - captured_args["start_date"]).days + 1 == 30
    assert result.data["analytics"]["financial"][0]["collected_revenue"] == "100.50"
    session.close.assert_called_once_with()
    session.rollback.assert_not_called()


def test_read_business_data_executor_rejects_missing_and_inactive_organizations(
    isolated_session_factory,
):
    db = isolated_session_factory()
    try:
        inactive_org = Organization(
            name="Inactive Org",
            email="inactive@example.com",
            is_active=False,
        )
        db.add(inactive_org)
        db.commit()
        inactive_org_id = inactive_org.id
    finally:
        db.close()

    executor = ReadBusinessDataExecutor(session_factory=isolated_session_factory)

    with pytest.raises(PermanentExecutionError) as missing_exc:
        executor.execute(
            _make_context(organization_id=uuid4()),
            {"action": "read_business_data"},
        )
    assert missing_exc.value.retryable is False
    assert missing_exc.value.code == "organization_not_found"

    with pytest.raises(PermanentExecutionError) as inactive_exc:
        executor.execute(
            _make_context(organization_id=inactive_org_id),
            {"action": "read_business_data"},
        )
    assert inactive_exc.value.retryable is False
    assert inactive_exc.value.code == "organization_inactive"


def test_read_business_data_executor_closes_session_and_masks_service_errors(monkeypatch):
    session = Mock()
    session.scalar.return_value = True
    secret_db_error = "psycopg operational detail password=secret host=internal"

    def failing_analytics(**kwargs):
        raise RuntimeError(secret_db_error)

    monkeypatch.setattr(executors_module, "get_business_analytics", failing_analytics)

    executor = ReadBusinessDataExecutor(session_factory=lambda: session)

    with pytest.raises(PermanentExecutionError) as exc_info:
        executor.execute(_make_context(), {"action": "read_business_data"})

    assert exc_info.value.retryable is False
    assert exc_info.value.code == "analytics_execution_failed"
    assert secret_db_error not in str(exc_info.value)
    assert "password" not in str(exc_info.value).lower()
    session.rollback.assert_called_once_with()
    session.close.assert_called_once_with()


def test_read_business_data_executor_rejects_invalid_config_and_org_override():
    session_factory = Mock()
    executor = ReadBusinessDataExecutor(session_factory=session_factory)
    other_org_id = str(uuid4())

    with pytest.raises(PermanentExecutionError) as exc_info:
        executor.execute(
            _make_context(),
            {"action": "read_business_data", "organization_id": other_org_id},
        )

    assert exc_info.value.retryable is False
    assert exc_info.value.code == "invalid_action_config"
    assert other_org_id not in str(exc_info.value)
    session_factory.assert_not_called()


def test_read_business_data_executor_requires_session_factory_and_timezone_aware_clock():
    executor_without_db = ReadBusinessDataExecutor()
    with pytest.raises(PermanentExecutionError) as missing_dep:
        executor_without_db.execute(_make_context(), {"action": "read_business_data"})
    assert missing_dep.value.code == "missing_dependency"

    executor_naive_clock = ReadBusinessDataExecutor(
        session_factory=Mock(),
        now_provider=lambda: datetime(2026, 12, 29, 10, 0),
    )
    with pytest.raises(PermanentExecutionError) as naive_exc:
        executor_naive_clock.execute(_make_context(), {"action": "read_business_data"})
    assert naive_exc.value.code == "invalid_timestamp"

    with pytest.raises(TypeError, match="session_factory"):
        ReadBusinessDataExecutor(session_factory="not_callable")  # type: ignore[arg-type]

    with pytest.raises(TypeError, match="now_provider"):
        ReadBusinessDataExecutor(now_provider="not_callable")  # type: ignore[arg-type]


@pytest.mark.parametrize(
    "transient_exc",
    [
        OperationalError("SELECT 1", {}, Exception("password=secret host=internal")),
        SQLAlchemyTimeoutError("QueuePool limit password=secret"),
        TimeoutError("socket timeout host=internal password=secret"),
    ],
)
def test_read_business_data_executor_classifies_transient_db_errors_as_retryable(
    monkeypatch,
    transient_exc,
):
    session = Mock()
    session.scalar.return_value = True

    def failing_analytics(**kwargs):
        raise transient_exc

    monkeypatch.setattr(executors_module, "get_business_analytics", failing_analytics)

    executor = ReadBusinessDataExecutor(session_factory=lambda: session)

    with pytest.raises(RetryableExecutionError) as exc_info:
        executor.execute(_make_context(), {"action": "read_business_data"})

    assert exc_info.value.retryable is True
    assert exc_info.value.code == "transient_database_error"
    assert "password" not in str(exc_info.value).lower()
    assert "internal" not in str(exc_info.value).lower()
    session.rollback.assert_called_once_with()
    session.close.assert_called_once_with()


def test_read_business_data_executor_classifies_transient_session_open_error():
    def failing_factory():
        raise OperationalError("CONNECT", {}, Exception("password=secret host=db"))

    executor = ReadBusinessDataExecutor(session_factory=failing_factory)

    with pytest.raises(RetryableExecutionError) as exc_info:
        executor.execute(_make_context(), {"action": "read_business_data"})

    assert exc_info.value.retryable is True
    assert exc_info.value.code == "transient_database_error"
    assert "password" not in str(exc_info.value).lower()


def test_read_business_data_executor_keeps_programming_and_value_errors_permanent(
    monkeypatch,
):
    for exc, expected_code in (
        (
            ProgrammingError("SELECT 1", {}, Exception("syntax error secret")),
            "analytics_execution_failed",
        ),
        (ValueError("Start date cannot be after end date."), "invalid_analytics_request"),
    ):
        session = Mock()
        session.scalar.return_value = True

        def failing_analytics(error=exc, **kwargs):
            raise error

        monkeypatch.setattr(executors_module, "get_business_analytics", failing_analytics)

        executor = ReadBusinessDataExecutor(session_factory=lambda s=session: s)

        with pytest.raises(PermanentExecutionError) as exc_info:
            executor.execute(_make_context(), {"action": "read_business_data"})

        assert exc_info.value.retryable is False
        assert exc_info.value.code == expected_code
        assert "secret" not in str(exc_info.value).lower()
        session.rollback.assert_called_once_with()
        session.close.assert_called_once_with()


def _notification_fixture(isolated_session_factory):
    """Seed two isolated organizations with active and inactive members."""

    db = isolated_session_factory()
    try:
        org_a = Organization(name="Org Alpha", email="alpha@example.com", is_active=True)
        org_no_email = Organization(name="Org No Email", email="   ", is_active=True)
        org_inactive = Organization(
            name="Org Inactive", email="inactive-org@example.com", is_active=False
        )
        org_b = Organization(name="Org Beta", email="beta@example.com", is_active=True)

        active_user = User(
            email="active.member@example.com",
            is_active=True,
            is_email_verified=True,
        )
        unverified_user = User(
            email="unverified.member@example.com",
            is_active=True,
            is_email_verified=False,
        )
        inactive_user = User(
            email="inactive.user@example.com",
            is_active=False,
            is_email_verified=True,
        )
        inactive_member_user = User(
            email="inactive.membership@example.com",
            is_active=True,
            is_email_verified=True,
        )
        other_org_user = User(
            email="other.org@example.com",
            is_active=True,
            is_email_verified=True,
        )

        db.add_all(
            [
                org_a,
                org_no_email,
                org_inactive,
                org_b,
                active_user,
                unverified_user,
                inactive_user,
                inactive_member_user,
                other_org_user,
            ]
        )
        db.flush()

        active_membership = OrganizationMembership(
            organization_id=org_a.id,
            user_id=active_user.id,
            role="manager",
            is_active=True,
        )
        unverified_membership = OrganizationMembership(
            organization_id=org_a.id,
            user_id=unverified_user.id,
            role="staff",
            is_active=True,
        )
        inactive_user_membership = OrganizationMembership(
            organization_id=org_a.id,
            user_id=inactive_user.id,
            role="staff",
            is_active=True,
        )
        inactive_membership = OrganizationMembership(
            organization_id=org_a.id,
            user_id=inactive_member_user.id,
            role="staff",
            is_active=False,
        )
        other_org_membership = OrganizationMembership(
            organization_id=org_b.id,
            user_id=other_org_user.id,
            role="owner",
            is_active=True,
        )
        db.add_all(
            [
                active_membership,
                unverified_membership,
                inactive_user_membership,
                inactive_membership,
                other_org_membership,
            ]
        )
        db.commit()

        return {
            "org_a_id": org_a.id,
            "org_no_email_id": org_no_email.id,
            "org_inactive_id": org_inactive.id,
            "org_b_id": org_b.id,
            "active_membership_id": active_membership.id,
            "unverified_membership_id": unverified_membership.id,
            "inactive_user_membership_id": inactive_user_membership.id,
            "inactive_membership_id": inactive_membership.id,
            "other_org_membership_id": other_org_membership.id,
        }
    finally:
        db.close()


def test_send_notification_executor_resolves_org_email_and_defers_delivery(
    isolated_session_factory,
    monkeypatch,
):
    import smtplib

    smtp_mock = Mock(side_effect=AssertionError("SMTP must not be called"))
    monkeypatch.setattr(smtplib, "SMTP", smtp_mock)

    data = _notification_fixture(isolated_session_factory)
    executor = SendNotificationExecutor(session_factory=isolated_session_factory)
    assert isinstance(executor, ActionExecutor)

    with pytest.raises(PermanentExecutionError) as exc_info:
        executor.execute(
            _make_context(organization_id=data["org_a_id"]),
            {
                "action": "send_notification",
                "recipient_type": "organization",
                "subject": "Weekly summary",
                "message": "Your report is ready.",
            },
        )

    assert exc_info.value.retryable is False
    assert exc_info.value.code == "notification_delivery_not_configured"
    assert "alpha@example.com" not in str(exc_info.value)
    assert "Your report is ready." not in str(exc_info.value)
    smtp_mock.assert_not_called()


def test_send_notification_executor_resolves_active_member_for_org(
    isolated_session_factory,
):
    data = _notification_fixture(isolated_session_factory)
    delivery_mock = Mock()
    executor = SendNotificationExecutor(
        session_factory=isolated_session_factory,
        delivery_service=delivery_mock,
    )

    context = _make_context(organization_id=data["org_a_id"])
    expected_message_id = build_notification_message_id(context.execution_id)

    result = executor.execute(
        context,
        {
            "action": "send_notification",
            "recipient_type": "member",
            "member_id": str(data["active_membership_id"]),
            "subject": "Task reminder",
            "message": "Please review the pending items.",
        },
    )

    assert result.success is True
    assert result.data == {
        "recipient_type": "member",
        "message_id": expected_message_id,
    }
    delivery_mock.assert_called_once_with(
        to_email="active.member@example.com",
        subject="Task reminder",
        message="Please review the pending items.",
        organization_name="Org Alpha",
        message_id=expected_message_id,
    )


def test_send_notification_executor_rejects_missing_inactive_and_no_email_org(
    isolated_session_factory,
):
    data = _notification_fixture(isolated_session_factory)
    executor = SendNotificationExecutor(session_factory=isolated_session_factory)
    base_config = {
        "action": "send_notification",
        "recipient_type": "organization",
        "subject": "Status",
        "message": "Body text",
    }

    with pytest.raises(PermanentExecutionError) as missing_exc:
        executor.execute(_make_context(organization_id=uuid4()), base_config)
    assert missing_exc.value.code == "organization_not_found"

    with pytest.raises(PermanentExecutionError) as inactive_exc:
        executor.execute(_make_context(organization_id=data["org_inactive_id"]), base_config)
    assert inactive_exc.value.code == "organization_inactive"
    assert "inactive-org@example.com" not in str(inactive_exc.value)

    with pytest.raises(PermanentExecutionError) as no_email_exc:
        executor.execute(_make_context(organization_id=data["org_no_email_id"]), base_config)
    assert no_email_exc.value.code == "recipient_not_found"


def test_send_notification_executor_rejects_invalid_and_cross_org_members(
    isolated_session_factory,
):
    data = _notification_fixture(isolated_session_factory)
    executor = SendNotificationExecutor(session_factory=isolated_session_factory)

    cases = [
        (uuid4(), "recipient_not_found"),
        (data["other_org_membership_id"], "recipient_not_found"),
        (data["inactive_user_membership_id"], "recipient_inactive"),
        (data["inactive_membership_id"], "recipient_inactive"),
        (data["unverified_membership_id"], "recipient_unverified"),
    ]

    for member_id, expected_code in cases:
        with pytest.raises(PermanentExecutionError) as exc_info:
            executor.execute(
                _make_context(organization_id=data["org_a_id"]),
                {
                    "action": "send_notification",
                    "recipient_type": "member",
                    "member_id": str(member_id),
                    "subject": "Private notice",
                    "message": "Sensitive body",
                },
            )
        assert exc_info.value.retryable is False
        assert exc_info.value.code == expected_code
        assert str(member_id) not in str(exc_info.value)
        assert "other.org@example.com" not in str(exc_info.value)
        assert "inactive.user@example.com" not in str(exc_info.value)
        assert "inactive.membership@example.com" not in str(exc_info.value)
        assert "Sensitive body" not in str(exc_info.value)


def test_send_notification_executor_rejects_ambiguous_member_resolution():
    session = Mock()
    org_result = Mock()
    org_result.first.return_value = ("Org Alpha", "alpha@example.com", True)
    member_result = Mock()
    member_result.all.return_value = [
        ("one@example.com", True, True, True),
        ("two@example.com", True, True, True),
    ]
    session.execute.side_effect = [org_result, member_result]

    executor = SendNotificationExecutor(session_factory=lambda: session)

    with pytest.raises(PermanentExecutionError) as exc_info:
        executor.execute(
            _make_context(),
            {
                "action": "send_notification",
                "recipient_type": "member",
                "member_id": str(uuid4()),
                "subject": "Hello",
                "message": "World",
            },
        )

    assert exc_info.value.code == "recipient_ambiguous"
    assert "one@example.com" not in str(exc_info.value)
    assert "two@example.com" not in str(exc_info.value)
    session.rollback.assert_called_once_with()
    session.close.assert_called_once_with()


@pytest.mark.parametrize(
    ("config", "expected_code", "secret"),
    [
        (
            {
                "action": "send_notification",
                "recipient_type": "organization",
                "email": "attacker@external.example",
                "subject": "Hi",
                "message": "Body",
            },
            "invalid_action_config",
            "attacker@external.example",
        ),
        (
            {
                "action": "send_notification",
                "recipient_type": "organization",
                "organization_id": "other-org-secret",
                "subject": "Hi",
                "message": "Body",
            },
            "invalid_action_config",
            "other-org-secret",
        ),
        (
            {
                "action": "send_notification",
                "subject": "Hi",
                "message": "Body",
            },
            "invalid_recipient",
            None,
        ),
        (
            {
                "action": "send_notification",
                "recipient_type": "external",
                "subject": "Hi",
                "message": "Body",
            },
            "invalid_recipient",
            "external",
        ),
        (
            {
                "action": "send_notification",
                "recipient_type": "organization",
                "member_id": str(uuid4()),
                "subject": "Hi",
                "message": "Body",
            },
            "invalid_recipient",
            None,
        ),
        (
            {
                "action": "send_notification",
                "recipient_type": "organization",
                "member_id": None,
                "subject": "Hi",
                "message": "Body",
            },
            "invalid_recipient",
            None,
        ),
        (
            {
                "action": "send_notification",
                "recipient_type": "member",
                "member_id": "not-a-uuid-secret",
                "subject": "Hi",
                "message": "Body",
            },
            "invalid_recipient",
            "not-a-uuid-secret",
        ),
        (
            {
                "action": "send_notification",
                "recipient_type": "organization",
                "message": "Body",
            },
            "invalid_subject",
            None,
        ),
        (
            {
                "action": "send_notification",
                "recipient_type": "organization",
                "subject": "   ",
                "message": "Body",
            },
            "invalid_subject",
            None,
        ),
        (
            {
                "action": "send_notification",
                "recipient_type": "organization",
                "subject": "Injected\r\nBcc: evil@example.com",
                "message": "Body",
            },
            "invalid_subject",
            "evil@example.com",
        ),
        (
            {
                "action": "send_notification",
                "recipient_type": "organization",
                "subject": "s" * (MAX_NOTIFICATION_SUBJECT_LENGTH + 1),
                "message": "Body",
            },
            "invalid_subject",
            None,
        ),
        (
            {
                "action": "send_notification",
                "recipient_type": "organization",
                "subject": "Hi",
            },
            "invalid_message",
            None,
        ),
        (
            {
                "action": "send_notification",
                "recipient_type": "organization",
                "subject": "Hi",
                "message": "   ",
            },
            "invalid_message",
            None,
        ),
        (
            {
                "action": "send_notification",
                "recipient_type": "organization",
                "subject": "Hi",
                "message": "m" * (MAX_NOTIFICATION_MESSAGE_LENGTH + 1),
            },
            "invalid_message",
            None,
        ),
        (
            {
                "action": "read_business_data",
                "recipient_type": "organization",
                "subject": "Hi",
                "message": "Body",
            },
            "action_mismatch",
            None,
        ),
        (
            "not-a-dict",
            "invalid_action_config",
            None,
        ),
    ],
)
def test_send_notification_executor_validates_config_safely(config, expected_code, secret):
    session_factory = Mock()
    executor = SendNotificationExecutor(session_factory=session_factory)

    with pytest.raises(PermanentExecutionError) as exc_info:
        executor.execute(_make_context(), config)  # type: ignore[arg-type]

    assert exc_info.value.retryable is False
    assert exc_info.value.code == expected_code
    if secret:
        assert secret not in str(exc_info.value)
    session_factory.assert_not_called()


def test_send_notification_executor_rejects_invalid_context_and_masks_unknown_errors():
    session = Mock()
    secret_db_error = "psycopg error password=topsecret host=internal-db"
    session.execute.side_effect = RuntimeError(secret_db_error)
    executor = SendNotificationExecutor(session_factory=lambda: session)

    with pytest.raises(PermanentExecutionError) as ctx_exc:
        executor.execute(
            "not-a-context",  # type: ignore[arg-type]
            {
                "action": "send_notification",
                "recipient_type": "organization",
                "subject": "Hi",
                "message": "Body",
            },
        )
    assert ctx_exc.value.code == "invalid_execution_context"
    session.execute.assert_not_called()

    with pytest.raises(PermanentExecutionError) as err_exc:
        executor.execute(
            _make_context(),
            {
                "action": "send_notification",
                "recipient_type": "organization",
                "subject": "Hi",
                "message": "Secret body",
            },
        )
    assert err_exc.value.retryable is False
    assert err_exc.value.code == "notification_execution_failed"
    assert secret_db_error not in str(err_exc.value)
    assert "topsecret" not in str(err_exc.value).lower()
    assert "Secret body" not in str(err_exc.value)
    session.rollback.assert_called_once_with()
    session.close.assert_called_once_with()


def test_send_notification_executor_classifies_transient_db_failure_and_closes_session():
    session = Mock()
    session.execute.side_effect = OperationalError(
        "SELECT 1", {}, Exception("password=secret host=internal")
    )
    executor = SendNotificationExecutor(session_factory=lambda: session)

    with pytest.raises(RetryableExecutionError) as exc_info:
        executor.execute(
            _make_context(),
            {
                "action": "send_notification",
                "recipient_type": "organization",
                "subject": "Hi",
                "message": "Body",
            },
        )

    assert exc_info.value.retryable is True
    assert exc_info.value.code == "transient_database_error"
    assert "password" not in str(exc_info.value).lower()
    session.rollback.assert_called_once_with()
    session.close.assert_called_once_with()


def test_send_notification_executor_validates_constructor_dependencies():
    with pytest.raises(TypeError, match="session_factory"):
        SendNotificationExecutor(session_factory="not_callable")  # type: ignore[arg-type]

    with pytest.raises(TypeError, match="delivery_service"):
        SendNotificationExecutor(delivery_service="not_callable")  # type: ignore[arg-type]

    missing_db_executor = SendNotificationExecutor()
    with pytest.raises(PermanentExecutionError) as exc_info:
        missing_db_executor.execute(
            _make_context(),
            {
                "action": "send_notification",
                "recipient_type": "organization",
                "subject": "Hi",
                "message": "Body",
            },
        )
    assert exc_info.value.code == "missing_dependency"


def test_build_notification_message_id_is_deterministic_with_domain_fallback():
    exec_id = uuid4()

    with_domain = build_notification_message_id(exec_id, from_email="alerts@AcmeStore.example")
    with_domain_again = build_notification_message_id(
        exec_id, from_email="alerts@AcmeStore.example"
    )
    assert with_domain == with_domain_again
    assert with_domain == f"<uvpilot-exec-{exec_id}@acmestore.example>"

    fallback = build_notification_message_id(exec_id, from_email="invalid-sender")
    assert fallback == f"<uvpilot-exec-{exec_id}@uvpilot.local>"


def test_default_registry_respects_feature_flag_and_explicit_di(
    isolated_session_factory,
    monkeypatch,
):
    data = _notification_fixture(isolated_session_factory)
    config = {
        "action": "send_notification",
        "recipient_type": "organization",
        "subject": "Flag check",
        "message": "Notification body.",
    }

    # Feature flag disabled -> stays safely deferred.
    monkeypatch.setattr(executors_module.settings, "AUTOMATION_NOTIFICATIONS_ENABLED", False)
    disabled_registry = build_default_executor_registry(session_factory=isolated_session_factory)
    with pytest.raises(PermanentExecutionError) as deferred_exc:
        disabled_registry.get("send_notification").execute(
            _make_context(organization_id=data["org_a_id"]),
            config,
        )
    assert deferred_exc.value.code == "notification_delivery_not_configured"

    # Feature flag enabled -> injects SmtpNotificationDeliveryService and sends via mocked helper.
    monkeypatch.setattr(executors_module.settings, "AUTOMATION_NOTIFICATIONS_ENABLED", True)
    send_mock = Mock(return_value="<uvpilot-exec-returned@example.com>")
    monkeypatch.setattr(executors_module, "send_automation_notification_email", send_mock)
    monkeypatch.setattr(executors_module.settings, "SMTP_FROM_EMAIL", "no-reply@example.com")

    ctx = _make_context(organization_id=data["org_a_id"])
    enabled_registry = build_default_executor_registry(session_factory=isolated_session_factory)
    result = enabled_registry.get("send_notification").execute(ctx, config)

    expected_mid = f"<uvpilot-exec-{ctx.execution_id}@example.com>"
    send_mock.assert_called_once_with(
        to_email="alpha@example.com",
        subject="Flag check",
        message="Notification body.",
        organization_name="Org Alpha",
        message_id=expected_mid,
    )
    assert result.success is True
    assert result.data == {
        "recipient_type": "organization",
        "provider": "smtp",
        "message_id": "<uvpilot-exec-returned@example.com>",
    }
    assert "alpha@example.com" not in json.dumps(result.data)
    assert "Notification body." not in json.dumps(result.data)

    # Explicit DI overrides feature flag even when enabled.
    explicit_mock = Mock(return_value={"provider": "custom", "message_id": expected_mid})
    override_registry = build_default_executor_registry(
        session_factory=isolated_session_factory,
        notification_delivery_service=explicit_mock,
    )
    override_result = override_registry.get("send_notification").execute(ctx, config)
    assert send_mock.call_count == 1
    explicit_mock.assert_called_once()
    assert override_result.data["provider"] == "custom"


@pytest.mark.parametrize(
    ("smtp_exc", "expected_cls", "expected_code"),
    [
        (
            RuntimeError("Email SMTP configuration is incomplete."),
            PermanentExecutionError,
            "notification_delivery_not_configured",
        ),
        (
            smtplib.SMTPAuthenticationError(535, b"Bad credentials secret-pass"),
            PermanentExecutionError,
            "smtp_auth_failed",
        ),
        (
            ssl.SSLError("SSL cert failure secret-host"),
            PermanentExecutionError,
            "smtp_tls_error",
        ),
        (
            smtplib.SMTPResponseException(550, b"Mailbox unavailable secret@example.com"),
            PermanentExecutionError,
            "smtp_permanent_error",
        ),
        (
            smtplib.SMTPResponseException(451, b"Try again later secret-host"),
            RetryableExecutionError,
            "smtp_transient_error",
        ),
        (
            smtplib.SMTPServerDisconnected("Connection dropped secret-host"),
            RetryableExecutionError,
            "smtp_transient_error",
        ),
        (
            smtplib.SMTPConnectError(421, b"Service unavailable secret-host"),
            RetryableExecutionError,
            "smtp_transient_error",
        ),
        (
            TimeoutError("SMTP timed out secret-host"),
            RetryableExecutionError,
            "smtp_transient_error",
        ),
        (
            ConnectionError("Network unreachable secret-host"),
            RetryableExecutionError,
            "smtp_transient_error",
        ),
        (
            smtplib.SMTPRecipientsRefused({"a@example.com": (450, b"Greylisted")}),
            RetryableExecutionError,
            "smtp_transient_error",
        ),
        (
            smtplib.SMTPRecipientsRefused({"a@example.com": (550, b"User unknown")}),
            PermanentExecutionError,
            "smtp_recipient_refused",
        ),
        (
            # Mixed 4xx + 5xx -> conservative permanent classification
            smtplib.SMTPRecipientsRefused(
                {
                    "a@example.com": (450, b"Greylisted"),
                    "b@example.com": (550, b"User unknown"),
                }
            ),
            PermanentExecutionError,
            "smtp_recipient_refused",
        ),
        (
            ValueError("Invalid header secret-subject"),
            PermanentExecutionError,
            "invalid_notification_payload",
        ),
        (
            OSError("Unexpected OS detail secret-pass"),
            PermanentExecutionError,
            "notification_delivery_failed",
        ),
    ],
)
def test_smtp_notification_delivery_service_classifies_and_masks_errors(
    monkeypatch,
    smtp_exc,
    expected_cls,
    expected_code,
):
    adapter = SmtpNotificationDeliveryService()
    assert isinstance(adapter, NotificationDeliveryService)

    send_mock = Mock(side_effect=smtp_exc)
    monkeypatch.setattr(executors_module, "send_automation_notification_email", send_mock)

    with pytest.raises(expected_cls) as exc_info:
        adapter(
            to_email="victim@example.com",
            subject="Private subject",
            message="Private message body",
            organization_name="Secret Org",
            message_id="<uvpilot-exec-test@example.com>",
        )

    msg = str(exc_info.value)
    assert exc_info.value.code == expected_code
    assert exc_info.value.retryable is (expected_cls is RetryableExecutionError)
    for sensitive in (
        "secret-pass",
        "secret-host",
        "secret-subject",
        "victim@example.com",
        "a@example.com",
        "b@example.com",
        "Private subject",
        "Private message body",
        "Greylisted",
        "User unknown",
        "Bad credentials",
    ):
        assert sensitive not in msg
