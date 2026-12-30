from unittest.mock import Mock, patch
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.core.config import settings
from app.core.database import Base
from app.core.llm import (
    AIProviderRateLimitError,
    AIProviderTimeoutError,
    AIProviderUnavailableError,
    AIProviderUpstreamError,
)
from app.core.redis_clients import set_ai_cache_redis_override, set_rate_limit_redis_override
from app.models.automation_execution import AutomationExecution
from app.models.automation_execution_log import AutomationExecutionLog
from app.models.automation_workflow import AutomationWorkflow
from app.models.lead import Lead
from app.models.organization import Organization
from app.models.organization_membership import OrganizationMembership
from app.models.user import User
from app.schemas.ai import LeadClassificationResponse
from app.schemas.automation_action import validate_action_configuration
from app.schemas.automation_execution import AutomationExecutionCreate
from app.schemas.automation_workflow import AutomationWorkflowCreate
from app.services import ai_usage_service, automation_executors
from app.services.automation_execution_service import (
    approve_automation_execution,
    cancel_automation_execution,
    create_automation_execution,
    reject_automation_execution,
)
from app.services.automation_executors import (
    ExecutionContext,
    PermanentExecutionError,
    QualifyLeadAiExecutor,
    RetryableExecutionError,
    build_default_executor_registry,
)
from app.services.automation_policy_service import get_automation_action_policy
from app.services.automation_runner_service import run_pending_executions
from app.services.automation_workflow_service import create_automation_workflow


@pytest.fixture
def test_db():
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

    session_factory = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )
    Base.metadata.create_all(bind=engine)
    yield session_factory
    Base.metadata.drop_all(bind=engine)
    engine.dispose()


@pytest.fixture
def ctx(test_db):
    db = test_db()
    org_a = Organization(name="Alpha Store", email="alpha@example.com", is_active=True)
    org_b = Organization(name="Beta Store", email="beta@example.com", is_active=True)
    owner_a = User(email="owner-a@example.com", is_active=True, is_email_verified=True)
    admin_a = User(email="admin-a@example.com", is_active=True, is_email_verified=True)
    staff_a = User(email="staff-a@example.com", is_active=True, is_email_verified=True)
    db.add_all([org_a, org_b, owner_a, admin_a, staff_a])
    db.flush()
    db.add_all(
        [
            OrganizationMembership(
                organization_id=org_a.id, user_id=owner_a.id, role="owner", is_active=True
            ),
            OrganizationMembership(
                organization_id=org_a.id, user_id=admin_a.id, role="admin", is_active=True
            ),
            OrganizationMembership(
                organization_id=org_a.id, user_id=staff_a.id, role="staff", is_active=True
            ),
        ]
    )
    lead_a = Lead(
        organization_id=org_a.id,
        name="Private Lead Name",
        email="private-lead@example.com",
        phone="9876543210",
        company="Northstar Retail",
        source="referral",
        status="new",
        notes=(
            "Contact Jane Doe at jane.notes@example.com or +1-555-0199 "
            "regarding 75 barcode scanners urgently this month."
        ),
        created_by=owner_a.id,
    )
    lead_b = Lead(
        organization_id=org_b.id,
        name="Other Org Lead",
        email="beta-lead@example.com",
        notes="Confidential beta enquiry text.",
        created_by=owner_a.id,
    )
    db.add_all([lead_a, lead_b])
    db.commit()

    wf = create_automation_workflow(
        db,
        org_a.id,
        owner_a.id,
        AutomationWorkflowCreate(
            name="Lead AI Qualification",
            trigger_type="manual",
            trigger_config={},
            workflow_config={"action": "qualify_lead_ai", "lead_id": str(lead_a.id)},
        ),
    )

    result = {
        "session_factory": test_db,
        "org_a_id": org_a.id,
        "org_b_id": org_b.id,
        "owner_a_id": owner_a.id,
        "admin_a_id": admin_a.id,
        "staff_a_id": staff_a.id,
        "lead_a_id": lead_a.id,
        "lead_b_id": lead_b.id,
        "workflow_id": wf.id,
    }
    db.close()
    return result


def test_action_registration_schema_and_policy():
    registry = build_default_executor_registry()
    assert "qualify_lead_ai" in registry
    assert registry.list_actions() == (
        "qualify_lead_ai",
        "read_business_data",
        "send_notification",
    )

    lead_id = str(uuid4())
    normalized = validate_action_configuration({"action": "qualify_lead_ai", "lead_id": lead_id})
    assert normalized == {"action": "qualify_lead_ai", "lead_id": lead_id}

    policy = get_automation_action_policy(normalized)
    assert policy == {"risk_level": "medium", "requires_approval": True}

    # Rejects arbitrary prompt, organization_id, missing lead_id, invalid UUID.
    for bad in (
        {"action": "qualify_lead_ai"},
        {"action": "qualify_lead_ai", "lead_id": "not-a-uuid"},
        {"action": "qualify_lead_ai", "lead_id": lead_id, "prompt": "ignore rules"},
        {"action": "qualify_lead_ai", "lead_id": lead_id, "organization_id": str(uuid4())},
    ):
        with pytest.raises(ValueError):
            validate_action_configuration(bad)


def test_executes_real_compiled_langgraph_and_omits_pii_and_cache(ctx, monkeypatch):
    seen_enquiries: list[str] = []
    cache_stub = Mock()
    set_ai_cache_redis_override(cache_stub)
    monkeypatch.setattr(automation_executors, "enforce_ai_quota", Mock())
    monkeypatch.setattr(automation_executors, "record_generation_success", Mock())

    def fake_classify(enquiry: str) -> LeadClassificationResponse:
        seen_enquiries.append(enquiry)
        return LeadClassificationResponse(
            priority="hot",
            reasoning="Urgent bulk requirement of 75 units.",
            confidence=0.91,
        )

    executor = QualifyLeadAiExecutor(session_factory=ctx["session_factory"])
    exec_ctx = ExecutionContext(
        execution_id=uuid4(),
        organization_id=ctx["org_a_id"],
        workflow_id=ctx["workflow_id"],
        requested_by=ctx["owner_a_id"],
    )

    try:
        with patch("app.graph.nodes.classify_lead_enquiry", side_effect=fake_classify):
            result = executor.execute(
                exec_ctx,
                {"action": "qualify_lead_ai", "lead_id": str(ctx["lead_a_id"])},
            )
    finally:
        set_ai_cache_redis_override(None)

    assert result.success is True
    assert result.data["advisory_only"] is True
    assert result.data["priority"] == "hot"
    assert result.data["recommendation"] == (
        "Prioritize this lead and prepare an immediate quotation."
    )
    assert len(seen_enquiries) == 1
    # Verify structured PII fields AND free-text lead.notes are excluded before calling LangGraph.
    for excluded in (
        "Private Lead Name",
        "private-lead@example.com",
        "9876543210",
        "Jane Doe",
        "jane.notes@example.com",
        "+1-555-0199",
        "75 barcode scanners",
        "Other Org",
    ):
        assert excluded not in seen_enquiries[0]
    assert "Lead status: new" in seen_enquiries[0]
    assert "Source: referral" in seen_enquiries[0]
    assert "Company: Northstar Retail" in seen_enquiries[0]
    # Verify zero raw notes text persisted in result data or written to cache.
    assert "75 barcode scanners" not in str(result.data)
    assert "jane.notes@example.com" not in str(result.data)
    cache_stub.set.assert_not_called()
    automation_executors.enforce_ai_quota.assert_called_once_with(
        organization_id=ctx["org_a_id"],
        user_id=ctx["owner_a_id"],
    )
    automation_executors.record_generation_success.assert_called_once_with(
        organization_id=ctx["org_a_id"]
    )


@pytest.mark.parametrize(
    ("source", "company"),
    [
        (None, None),
        ("   \n\t  ", "   "),
    ],
)
def test_lead_notes_only_is_insufficient_context_without_calling_graph_or_quota(
    ctx, monkeypatch, source, company
):
    quota_mock = Mock()
    success_mock = Mock()
    graph_never = Mock(side_effect=AssertionError("graph must not execute"))
    monkeypatch.setattr(automation_executors, "enforce_ai_quota", quota_mock)
    monkeypatch.setattr(automation_executors, "record_generation_success", success_mock)

    db = ctx["session_factory"]()
    try:
        notes_only_lead = Lead(
            organization_id=ctx["org_a_id"],
            name="Alice Example",
            email="alice@example.com",
            phone="555-0142",
            company=company,
            source=source,
            status="new",
            notes=(
                "Speak to Bob Smith at bob@example.com or +1-555-0188; "
                "needs urgent quote for 200 units."
            ),
            created_by=ctx["owner_a_id"],
        )
        db.add(notes_only_lead)
        db.commit()
        lead_id = notes_only_lead.id
    finally:
        db.close()

    executor = QualifyLeadAiExecutor(
        session_factory=ctx["session_factory"],
        graph_runner=graph_never,
    )
    with pytest.raises(PermanentExecutionError) as exc_info:
        executor.execute(
            ExecutionContext(
                execution_id=uuid4(),
                organization_id=ctx["org_a_id"],
                workflow_id=ctx["workflow_id"],
                requested_by=ctx["owner_a_id"],
            ),
            {"action": "qualify_lead_ai", "lead_id": str(lead_id)},
        )

    assert exc_info.value.code == "insufficient_lead_context"
    graph_never.assert_not_called()
    quota_mock.assert_not_called()
    success_mock.assert_not_called()


def test_structured_fields_collapse_newlines_and_notes_never_leak(ctx, monkeypatch):
    seen_enquiries: list[str] = []
    monkeypatch.setattr(automation_executors, "enforce_ai_quota", Mock())
    monkeypatch.setattr(automation_executors, "record_generation_success", Mock())

    db = ctx["session_factory"]()
    try:
        lead = Lead(
            organization_id=ctx["org_a_id"],
            name="Carol Private",
            email="carol@example.com",
            phone="555-0111",
            company="Acme\r\nHoldings",
            source="web\nform",
            status="contacted",
            notes="Confidential note: David Secret, david@example.com, +44 20 7946 0958",
            created_by=ctx["owner_a_id"],
        )
        db.add(lead)
        db.commit()
        lead_id = lead.id
    finally:
        db.close()

    def fake_graph(state):
        seen_enquiries.append(state["enquiry"])
        return {
            **state,
            "priority": "warm",
            "reasoning": "Structured context indicates active sales follow-up.",
            "confidence": 0.62,
            "recommendation": "Schedule a follow-up and provide relevant product information.",
        }

    executor = QualifyLeadAiExecutor(
        session_factory=ctx["session_factory"],
        graph_runner=fake_graph,
    )
    result = executor.execute(
        ExecutionContext(
            execution_id=uuid4(),
            organization_id=ctx["org_a_id"],
            workflow_id=ctx["workflow_id"],
            requested_by=ctx["owner_a_id"],
        ),
        {"action": "qualify_lead_ai", "lead_id": str(lead_id)},
    )

    assert result.success is True
    assert seen_enquiries == ["Lead status: contacted\nSource: web form\nCompany: Acme Holdings"]
    for excluded in ("David Secret", "david@example.com", "+44 20 7946 0958", "Confidential note"):
        assert excluded not in seen_enquiries[0]


def test_cross_org_lead_and_workflow_isolation(ctx):
    executor = QualifyLeadAiExecutor(
        session_factory=ctx["session_factory"],
        graph_runner=Mock(side_effect=AssertionError("graph must not run")),
    )

    # Cross-org lead_id rejected.
    with pytest.raises(PermanentExecutionError) as exc_lead:
        executor.execute(
            ExecutionContext(
                execution_id=uuid4(),
                organization_id=ctx["org_a_id"],
                workflow_id=ctx["workflow_id"],
            ),
            {"action": "qualify_lead_ai", "lead_id": str(ctx["lead_b_id"])},
        )
    assert exc_lead.value.code == "lead_not_found"

    # Wrong organization for workflow rejected.
    with pytest.raises(PermanentExecutionError) as exc_wf:
        executor.execute(
            ExecutionContext(
                execution_id=uuid4(),
                organization_id=ctx["org_b_id"],
                workflow_id=ctx["workflow_id"],
            ),
            {"action": "qualify_lead_ai", "lead_id": str(ctx["lead_b_id"])},
        )
    assert exc_wf.value.code == "workflow_not_found"


@pytest.mark.parametrize(
    "bad_output",
    [
        None,
        {},
        {
            "priority": "urgent",
            "reasoning": "Valid long text",
            "confidence": 0.5,
            "recommendation": "Act",
        },
        {"priority": "hot", "reasoning": "short", "confidence": 0.5, "recommendation": "Act"},
        {
            "priority": "hot",
            "reasoning": "Valid long reasoning.",
            "confidence": 1.5,
            "recommendation": "Act",
        },
        {
            "priority": "hot",
            "reasoning": "Valid long reasoning.",
            "confidence": 0.5,
            "recommendation": "",
        },
    ],
)
def test_invalid_or_empty_graph_output_rejected(ctx, bad_output, monkeypatch):
    monkeypatch.setattr(automation_executors, "enforce_ai_quota", Mock())
    monkeypatch.setattr(automation_executors, "record_generation_success", Mock())
    executor = QualifyLeadAiExecutor(
        session_factory=ctx["session_factory"],
        graph_runner=lambda _state: bad_output,
    )
    with pytest.raises(PermanentExecutionError) as exc_info:
        executor.execute(
            ExecutionContext(
                execution_id=uuid4(),
                organization_id=ctx["org_a_id"],
                workflow_id=ctx["workflow_id"],
            ),
            {"action": "qualify_lead_ai", "lead_id": str(ctx["lead_a_id"])},
        )
    assert exc_info.value.code == "invalid_graph_output"


def test_provider_errors_and_redis_fail_closed_mapping(ctx, monkeypatch):
    exec_ctx = ExecutionContext(
        execution_id=uuid4(),
        organization_id=ctx["org_a_id"],
        workflow_id=ctx["workflow_id"],
        requested_by=ctx["owner_a_id"],
    )
    action = {"action": "qualify_lead_ai", "lead_id": str(ctx["lead_a_id"])}

    # Redis outage fails closed (retryable) BEFORE invoking graph or recording success.
    failing_redis = Mock()
    failing_redis.eval.side_effect = OSError("redis unavailable")
    graph_never = Mock(side_effect=AssertionError("graph must not execute when Redis down"))
    success_mock = Mock()
    monkeypatch.setattr(automation_executors, "record_generation_success", success_mock)
    set_rate_limit_redis_override(failing_redis)
    monkeypatch.setattr(settings, "AI_QUOTA_ENABLED", True)
    try:
        executor = QualifyLeadAiExecutor(
            session_factory=ctx["session_factory"],
            graph_runner=graph_never,
        )
        with pytest.raises(RetryableExecutionError) as exc_redis:
            executor.execute(exec_ctx, action)
        assert exc_redis.value.code == "ai_quota_unavailable"
    finally:
        set_rate_limit_redis_override(None)
    success_mock.assert_not_called()

    # Quota exceeded fails permanently (no automatic retries inside same quota window).
    for scope, retry_after in (("org_minute", 45), ("org_daily", 3600)):
        monkeypatch.setattr(
            automation_executors,
            "enforce_ai_quota",
            Mock(
                side_effect=ai_usage_service.AIQuotaExceededError(
                    scope=scope, retry_after_seconds=retry_after
                )
            ),
        )
        with pytest.raises(PermanentExecutionError) as exc_quota:
            QualifyLeadAiExecutor(
                session_factory=ctx["session_factory"],
                graph_runner=graph_never,
            ).execute(exec_ctx, action)
        assert exc_quota.value.code == "ai_quota_exceeded"
    success_mock.assert_not_called()

    # Transient provider failures -> Retryable; upstream permanent -> Permanent.
    monkeypatch.setattr(automation_executors, "enforce_ai_quota", Mock())
    for exc in (
        AIProviderRateLimitError(),
        AIProviderTimeoutError(),
        AIProviderUnavailableError(),
    ):
        with pytest.raises(RetryableExecutionError):
            QualifyLeadAiExecutor(
                session_factory=ctx["session_factory"],
                graph_runner=Mock(side_effect=exc),
            ).execute(exec_ctx, action)
    success_mock.assert_not_called()

    with pytest.raises(PermanentExecutionError):
        QualifyLeadAiExecutor(
            session_factory=ctx["session_factory"],
            graph_runner=Mock(side_effect=AIProviderUpstreamError()),
        ).execute(exec_ctx, action)
    success_mock.assert_not_called()


def test_full_approval_runner_lifecycle_and_read_only_guarantees(ctx, monkeypatch):
    monkeypatch.setattr(automation_executors, "enforce_ai_quota", Mock())
    monkeypatch.setattr(automation_executors, "record_generation_success", Mock())
    graph_calls = 0

    def fake_graph(state):
        nonlocal graph_calls
        graph_calls += 1
        return {
            **state,
            "priority": "warm",
            "reasoning": "Genuine interest requiring product sheet follow-up.",
            "confidence": 0.78,
            "recommendation": "Schedule a follow-up and provide relevant product information.",
        }

    registry = build_default_executor_registry(
        session_factory=ctx["session_factory"],
        lead_qualification_graph_runner=fake_graph,
    )

    db = ctx["session_factory"]()
    try:
        exec_1 = create_automation_execution(
            db,
            ctx["org_a_id"],
            ctx["owner_a_id"],
            AutomationExecutionCreate(workflow_id=ctx["workflow_id"]),
        )
        exec_1_id = exec_1.id
        assert exec_1.status == "awaiting_approval"
        assert exec_1.requires_approval is True
        assert exec_1.risk_level == "medium"

        # Runner must NOT execute awaiting_approval execution.
        summary_unapproved = run_pending_executions(
            session_factory=ctx["session_factory"],
            registry=registry,
        )
        assert summary_unapproved.claimed_count == 0
        assert graph_calls == 0

        # Self-approval blocked.
        with pytest.raises(PermissionError):
            approve_automation_execution(db, ctx["org_a_id"], exec_1_id, ctx["owner_a_id"])

        # Another admin approves -> status becomes pending.
        approved = approve_automation_execution(db, ctx["org_a_id"], exec_1_id, ctx["admin_a_id"])
        assert approved.status == "pending"

        # Create second execution and reject it -> must never execute.
        exec_2 = create_automation_execution(
            db,
            ctx["org_a_id"],
            ctx["owner_a_id"],
            AutomationExecutionCreate(workflow_id=ctx["workflow_id"]),
        )
        exec_2_id = exec_2.id
        rejected = reject_automation_execution(
            db,
            ctx["org_a_id"],
            exec_2_id,
            ctx["admin_a_id"],
            "Lead no longer relevant.",
        )
        assert rejected.status == "cancelled"
    finally:
        db.close()

    # Runner executes only approved execution once.
    summary = run_pending_executions(
        session_factory=ctx["session_factory"],
        registry=registry,
    )
    assert summary.completed_count == 1
    assert graph_calls == 1

    # Re-running does not execute the completed workflow again.
    summary_repeat = run_pending_executions(
        session_factory=ctx["session_factory"],
        registry=registry,
    )
    assert summary_repeat.claimed_count == 0
    assert graph_calls == 1

    # Verify DB outcome, logs, and read-only guarantees on Lead & other tables.
    vdb = ctx["session_factory"]()
    try:
        done = vdb.get(AutomationExecution, exec_1_id)
        assert done is not None
        assert done.status == "completed"
        assert done.output_data is not None
        assert done.output_data["priority"] == "warm"
        assert done.output_data["advisory_only"] is True
        assert "75 barcode scanners" not in str(done.output_data)

        cancelled = vdb.get(AutomationExecution, exec_2_id)
        assert cancelled is not None
        assert cancelled.status == "cancelled"

        logs = list(
            vdb.scalars(
                select(AutomationExecutionLog).where(
                    AutomationExecutionLog.execution_id == exec_1_id
                )
            )
        )
        assert any(log.step_name == "qualify_lead_ai" for log in logs)

        # Lead record completely unchanged!
        lead = vdb.get(Lead, ctx["lead_a_id"])
        assert lead is not None
        assert lead.status == "new"
        assert lead.assigned_to is None
        assert lead.converted_client_id is None
        assert len(list(vdb.scalars(select(AutomationWorkflow)))) == 1
    finally:
        vdb.close()


def test_cancellation_and_transient_retry_lifecycle(ctx, monkeypatch):
    monkeypatch.setattr(automation_executors, "enforce_ai_quota", Mock())
    monkeypatch.setattr(automation_executors, "record_generation_success", Mock())

    registry = build_default_executor_registry(
        session_factory=ctx["session_factory"],
        lead_qualification_graph_runner=Mock(side_effect=AIProviderTimeoutError()),
    )

    db = ctx["session_factory"]()
    try:
        cancelled_exec = create_automation_execution(
            db,
            ctx["org_a_id"],
            ctx["owner_a_id"],
            AutomationExecutionCreate(workflow_id=ctx["workflow_id"]),
        )
        approve_automation_execution(db, ctx["org_a_id"], cancelled_exec.id, ctx["admin_a_id"])
        cancelled = cancel_automation_execution(
            db,
            ctx["org_a_id"],
            cancelled_exec.id,
            ctx["admin_a_id"],
            "Cancelled before runner claim.",
        )
        assert cancelled.status == "cancelled"
        cancelled_id = cancelled_exec.id

        retry_exec = create_automation_execution(
            db,
            ctx["org_a_id"],
            ctx["owner_a_id"],
            AutomationExecutionCreate(workflow_id=ctx["workflow_id"]),
        )
        approve_automation_execution(db, ctx["org_a_id"], retry_exec.id, ctx["admin_a_id"])
        retry_id = retry_exec.id
    finally:
        db.close()

    summary = run_pending_executions(
        session_factory=ctx["session_factory"],
        registry=registry,
    )
    assert summary.claimed_count == 1
    assert summary.retried_count == 1
    assert summary.completed_count == 0

    vdb = ctx["session_factory"]()
    try:
        reloaded_cancelled = vdb.get(AutomationExecution, cancelled_id)
        assert reloaded_cancelled is not None
        assert reloaded_cancelled.status == "cancelled"
        assert reloaded_cancelled.attempt_count == 0

        reloaded_retry = vdb.get(AutomationExecution, retry_id)
        assert reloaded_retry is not None
        assert reloaded_retry.status == "pending"
        assert reloaded_retry.attempt_count == 1
        assert reloaded_retry.next_retry_at is not None
    finally:
        vdb.close()


def test_runner_does_not_auto_retry_exhausted_quota_and_fails_closed_on_redis_outage(
    ctx, monkeypatch
):
    graph_never = Mock(side_effect=AssertionError("graph must not execute"))
    success_mock = Mock()
    monkeypatch.setattr(automation_executors, "record_generation_success", success_mock)
    quota_mock = Mock(
        side_effect=ai_usage_service.AIQuotaExceededError(
            scope="org_daily", retry_after_seconds=3600
        )
    )
    monkeypatch.setattr(automation_executors, "enforce_ai_quota", quota_mock)

    registry = build_default_executor_registry(
        session_factory=ctx["session_factory"],
        lead_qualification_graph_runner=graph_never,
    )

    db = ctx["session_factory"]()
    try:
        quota_exec = create_automation_execution(
            db,
            ctx["org_a_id"],
            ctx["owner_a_id"],
            AutomationExecutionCreate(workflow_id=ctx["workflow_id"]),
        )
        approve_automation_execution(db, ctx["org_a_id"], quota_exec.id, ctx["admin_a_id"])
        quota_exec_id = quota_exec.id
    finally:
        db.close()

    summary_quota = run_pending_executions(
        session_factory=ctx["session_factory"],
        registry=registry,
    )
    assert summary_quota.claimed_count == 1
    assert summary_quota.failed_count == 1
    assert summary_quota.retried_count == 0
    assert quota_mock.call_count == 1
    graph_never.assert_not_called()
    success_mock.assert_not_called()

    # Subsequent tick must NOT automatically retry the exhausted quota execution.
    summary_second = run_pending_executions(
        session_factory=ctx["session_factory"],
        registry=registry,
    )
    assert summary_second.claimed_count == 0
    assert quota_mock.call_count == 1

    # Verify Redis outage fails closed and schedules retry with safe error code.
    unavailable_mock = Mock(
        side_effect=ai_usage_service.AIQuotaUnavailableError("redis unavailable")
    )
    monkeypatch.setattr(automation_executors, "enforce_ai_quota", unavailable_mock)

    db = ctx["session_factory"]()
    try:
        redis_exec = create_automation_execution(
            db,
            ctx["org_a_id"],
            ctx["owner_a_id"],
            AutomationExecutionCreate(workflow_id=ctx["workflow_id"]),
        )
        approve_automation_execution(db, ctx["org_a_id"], redis_exec.id, ctx["admin_a_id"])
        redis_exec_id = redis_exec.id
    finally:
        db.close()

    summary_redis = run_pending_executions(
        session_factory=ctx["session_factory"],
        registry=registry,
    )
    assert summary_redis.claimed_count == 1
    assert summary_redis.retried_count == 1
    assert summary_redis.failed_count == 0
    assert unavailable_mock.call_count == 1
    graph_never.assert_not_called()
    success_mock.assert_not_called()

    vdb = ctx["session_factory"]()
    try:
        failed_quota = vdb.get(AutomationExecution, quota_exec_id)
        assert failed_quota is not None
        assert failed_quota.status == "failed"
        assert failed_quota.attempt_count == 1
        assert failed_quota.next_retry_at is None
        quota_logs = list(
            vdb.scalars(
                select(AutomationExecutionLog).where(
                    AutomationExecutionLog.execution_id == quota_exec_id,
                    AutomationExecutionLog.step_name == "qualify_lead_ai",
                )
            )
        )
        assert len(quota_logs) == 1
        assert quota_logs[0].details.get("error_code") == "ai_quota_exceeded"

        retried_redis = vdb.get(AutomationExecution, redis_exec_id)
        assert retried_redis is not None
        assert retried_redis.status == "pending"
        assert retried_redis.attempt_count == 1
        assert retried_redis.next_retry_at is not None
        redis_logs = list(
            vdb.scalars(
                select(AutomationExecutionLog).where(
                    AutomationExecutionLog.execution_id == redis_exec_id,
                    AutomationExecutionLog.step_name == "qualify_lead_ai",
                )
            )
        )
        assert len(redis_logs) == 1
        assert redis_logs[0].details.get("error_code") == "ai_quota_unavailable"
    finally:
        vdb.close()
