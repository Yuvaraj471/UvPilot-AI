import json
from datetime import date
from unittest.mock import patch
from uuid import uuid4

import pytest
from google.genai import errors as genai_errors
from langchain_core.exceptions import (
    ModelConnectionError,
    ModelRateLimitError,
    ModelTimeoutError,
    OutputParserException,
)
from pydantic import ValidationError

from app.core import llm as llm_module
from app.core.config import Settings
from app.core.llm import (
    AIProviderRateLimitError,
    AIProviderTimeoutError,
    AIProviderUnavailableError,
    AIProviderUpstreamError,
    classify_ai_provider_error,
    get_gemini_model,
)
from app.schemas.agent import AgentAnalysisResponse
from app.schemas.analytics import (
    BusinessAnalyticsResponse,
    BusinessInsightsResponse,
    FinancialMetric,
    LeadAnalyticsResponse,
    ProjectAnalyticsResponse,
    TaskAnalyticsResponse,
)
from app.services import business_insights_service


def test_generate_business_insights(monkeypatch):
    organization_id = uuid4()
    start_date = date(2026, 1, 1)
    end_date = date(2026, 12, 31)

    analytics = BusinessAnalyticsResponse(
        organization_id=organization_id,
        start_date=start_date,
        end_date=end_date,
        financial=[
            FinancialMetric(
                currency="INR",
                collected_revenue="100000",
                invoiced_revenue="120000",
                outstanding_balance="20000",
                total_expenses="40000",
                net_cash_flow="60000",
            )
        ],
        leads=LeadAnalyticsResponse(
            total_leads=100,
            converted_leads=25,
            conversion_rate=25.0,
        ),
        projects=ProjectAnalyticsResponse(
            total_projects=20,
            active_projects=8,
            completed_projects=10,
            overdue_projects=2,
        ),
        tasks=TaskAnalyticsResponse(
            total_tasks=200,
            completed_tasks=150,
            pending_tasks=40,
            overdue_tasks=10,
        ),
    )

    insights = AgentAnalysisResponse(
        summary="Business performance is positive.",
        findings=["Revenue exceeds expenses."],
        recommendations=["Follow up on outstanding invoices."],
        confidence=0.95,
    )

    captured = {}

    def mock_get_business_analytics(
        db,
        organization_id,
        start_date,
        end_date,
    ):
        captured["analytics_args"] = (
            db,
            organization_id,
            start_date,
            end_date,
        )
        return analytics

    def mock_run_insights_agent(context):
        captured["context"] = json.loads(context)
        return insights

    monkeypatch.setattr(
        business_insights_service,
        "get_business_analytics",
        mock_get_business_analytics,
    )
    monkeypatch.setattr(
        business_insights_service,
        "run_insights_agent",
        mock_run_insights_agent,
    )

    db = object()

    result = business_insights_service.generate_business_insights(
        db=db,
        organization_id=organization_id,
        start_date=start_date,
        end_date=end_date,
    )

    assert isinstance(result, BusinessInsightsResponse)
    assert result.analytics == analytics
    assert result.insights == insights

    assert captured["analytics_args"] == (
        db,
        organization_id,
        start_date,
        end_date,
    )

    assert captured["context"]["leads"]["total_leads"] == 100
    assert captured["context"]["financial"][0]["currency"] == "INR"


def test_llm_settings_defaults_and_validation():
    base_kwargs = {
        "DATABASE_URL": "postgresql+psycopg://user:pass@localhost:5433/uvpilot_db",
        "GEMINI_API_KEY": "test-dummy-key",
        "SECRET_KEY": "test-secret-key",
    }
    cfg = Settings(_env_file=None, **base_kwargs)
    assert cfg.GEMINI_TIMEOUT_SECONDS == 30.0
    assert cfg.GEMINI_MAX_RETRIES == 2
    assert cfg.GEMINI_MAX_OUTPUT_TOKENS == 2048

    for bad_timeout in (0, -5, 301, float("inf"), float("nan")):
        with pytest.raises(ValidationError):
            Settings(_env_file=None, GEMINI_TIMEOUT_SECONDS=bad_timeout, **base_kwargs)

    for bad_retries in (-1, 6):
        with pytest.raises(ValidationError):
            Settings(_env_file=None, GEMINI_MAX_RETRIES=bad_retries, **base_kwargs)

    for bad_tokens in (64, 10000):
        with pytest.raises(ValidationError):
            Settings(_env_file=None, GEMINI_MAX_OUTPUT_TOKENS=bad_tokens, **base_kwargs)


def test_get_gemini_model_passes_bounded_settings_and_caches():
    get_gemini_model.cache_clear()
    try:
        with patch.object(llm_module, "ChatGoogleGenerativeAI") as mock_cls:
            sentinel = object()
            mock_cls.return_value = sentinel

            first = get_gemini_model()
            second = get_gemini_model()

            assert first is sentinel
            assert second is sentinel
            assert mock_cls.call_count == 1

            kwargs = mock_cls.call_args.kwargs
            assert kwargs["timeout"] == llm_module.settings.GEMINI_TIMEOUT_SECONDS
            assert kwargs["max_retries"] == llm_module.settings.GEMINI_MAX_RETRIES
            assert kwargs["max_output_tokens"] == llm_module.settings.GEMINI_MAX_OUTPUT_TOKENS
            assert kwargs["model"] == llm_module.settings.GEMINI_MODEL
    finally:
        get_gemini_model.cache_clear()


@pytest.mark.parametrize(
    ("exc", "expected_cls", "expected_status"),
    [
        (ModelRateLimitError("secret quota detail"), AIProviderRateLimitError, 429),
        (
            genai_errors.ClientError(429, {"error": {"message": "raw-429"}}),
            AIProviderRateLimitError,
            429,
        ),
        (ModelTimeoutError("secret timeout detail"), AIProviderTimeoutError, 504),
        (TimeoutError("socket timed out"), AIProviderTimeoutError, 504),
        (
            genai_errors.ServerError(504, {"error": {"message": "raw-504"}}),
            AIProviderTimeoutError,
            504,
        ),
        (ModelConnectionError("secret conn detail"), AIProviderUnavailableError, 503),
        (ConnectionError("refused"), AIProviderUnavailableError, 503),
        (
            genai_errors.ServerError(503, {"error": {"message": "raw-503"}}),
            AIProviderUnavailableError,
            503,
        ),
        (
            genai_errors.ServerError(500, {"error": {"message": "raw-500"}}),
            AIProviderUpstreamError,
            502,
        ),
        (OutputParserException("raw bad json output"), AIProviderUpstreamError, 502),
    ],
)
def test_classify_ai_provider_error_maps_known_exceptions(exc, expected_cls, expected_status):
    mapped = classify_ai_provider_error(exc)
    assert isinstance(mapped, expected_cls)
    assert mapped.status_code == expected_status
    for leaked in ("secret", "raw-", "socket", "refused"):
        assert leaked not in mapped.public_message


def test_classify_ai_provider_error_ignores_unrelated_bugs():
    assert classify_ai_provider_error(KeyError("missing_field")) is None
    assert classify_ai_provider_error(RuntimeError("internal bug")) is None
    assert classify_ai_provider_error(ValueError("bad date")) is None


def test_generate_business_insights_maps_provider_error_without_leaking(monkeypatch):
    org_id = uuid4()
    start_date = date(2026, 12, 1)
    end_date = date(2026, 12, 31)
    analytics = BusinessAnalyticsResponse(
        organization_id=org_id,
        start_date=start_date,
        end_date=end_date,
        financial=[],
        leads=LeadAnalyticsResponse(total_leads=0, converted_leads=0, conversion_rate=0.0),
        projects=ProjectAnalyticsResponse(
            total_projects=0, active_projects=0, completed_projects=0, overdue_projects=0
        ),
        tasks=TaskAnalyticsResponse(
            total_tasks=0, completed_tasks=0, pending_tasks=0, overdue_tasks=0
        ),
    )

    monkeypatch.setattr(
        business_insights_service,
        "get_business_analytics",
        lambda db, organization_id, start_date, end_date: analytics,
    )

    def fail_rate_limit(context):
        raise ModelRateLimitError("SUPER_SECRET_PROVIDER_TEXT")

    monkeypatch.setattr(business_insights_service, "run_insights_agent", fail_rate_limit)

    with pytest.raises(AIProviderRateLimitError) as exc_info:
        business_insights_service.generate_business_insights(
            db=object(),
            organization_id=org_id,
            start_date=start_date,
            end_date=end_date,
        )
    assert "SUPER_SECRET_PROVIDER_TEXT" not in str(exc_info.value)


def test_generate_business_insights_does_not_mask_unrelated_bugs(monkeypatch):
    org_id = uuid4()
    analytics = BusinessAnalyticsResponse(
        organization_id=org_id,
        start_date=date(2026, 12, 1),
        end_date=date(2026, 12, 31),
        financial=[],
        leads=LeadAnalyticsResponse(total_leads=0, converted_leads=0, conversion_rate=0.0),
        projects=ProjectAnalyticsResponse(
            total_projects=0, active_projects=0, completed_projects=0, overdue_projects=0
        ),
        tasks=TaskAnalyticsResponse(
            total_tasks=0, completed_tasks=0, pending_tasks=0, overdue_tasks=0
        ),
    )
    monkeypatch.setattr(
        business_insights_service,
        "get_business_analytics",
        lambda db, organization_id, start_date, end_date: analytics,
    )
    monkeypatch.setattr(
        business_insights_service,
        "run_insights_agent",
        lambda context: (_ for _ in ()).throw(KeyError("bug_key")),
    )

    with pytest.raises(KeyError, match="bug_key"):
        business_insights_service.generate_business_insights(
            db=object(),
            organization_id=org_id,
            start_date=date(2026, 12, 1),
            end_date=date(2026, 12, 31),
        )
