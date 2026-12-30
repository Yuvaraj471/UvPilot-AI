import asyncio
import io
import json
import logging
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.config import Settings
from app.core.logging import (
    JsonLogFormatter,
    get_request_id,
    is_valid_request_id,
    request_id_context,
    set_request_id,
    setup_logging,
)
from app.main import RequestCorrelationMiddleware
from app.main import app as main_app


def _make_isolated_json_logger() -> tuple[logging.Logger, io.StringIO, logging.Handler]:
    stream = io.StringIO()
    handler = logging.StreamHandler(stream)
    handler.setFormatter(JsonLogFormatter())
    logger_name = f"uvpilot.test.json.{uuid4().hex}"
    test_logger = logging.getLogger(logger_name)
    test_logger.setLevel(logging.INFO)
    test_logger.handlers = [handler]
    test_logger.propagate = False
    return test_logger, stream, handler


def test_log_format_defaults_to_text_and_validates_allowed_values():
    default_settings = Settings(
        DATABASE_URL="sqlite://",
        GEMINI_API_KEY="dummy-gemini-key",
        SECRET_KEY="dummy-secret-key",
        _env_file=None,
    )
    assert default_settings.LOG_FORMAT == "text"

    json_settings = Settings(
        DATABASE_URL="sqlite://",
        GEMINI_API_KEY="dummy-gemini-key",
        SECRET_KEY="dummy-secret-key",
        LOG_FORMAT="  JSON  ",
        _env_file=None,
    )
    assert json_settings.LOG_FORMAT == "json"

    with pytest.raises(ValidationError, match="LOG_FORMAT"):
        Settings(
            DATABASE_URL="sqlite://",
            GEMINI_API_KEY="dummy-gemini-key",
            SECRET_KEY="dummy-secret-key",
            LOG_FORMAT="xml",
            _env_file=None,
        )

    with pytest.raises(ValueError, match="LOG_FORMAT"):
        setup_logging(log_format="yaml")

    try:
        setup_logging(log_format="json")
        root_formatter = logging.getLogger().handlers[0].formatter
        assert isinstance(root_formatter, JsonLogFormatter)

        setup_logging(log_format="text")
        text_formatter = logging.getLogger().handlers[0].formatter
        assert not isinstance(text_formatter, JsonLogFormatter)
    finally:
        setup_logging()


def test_json_formatter_emits_valid_json_with_required_fields():
    test_logger, stream, _ = _make_isolated_json_logger()
    org_id = uuid4()

    test_logger.info(
        "Sample structured message",
        extra={
            "organization_id": org_id,
            "http_method": "GET",
            "status_code": 200,
            "duration_ms": 12.5,
        },
    )

    lines = [line for line in stream.getvalue().splitlines() if line.strip()]
    assert len(lines) == 1
    payload = json.loads(lines[0])
    assert payload["level"] == "INFO"
    assert payload["logger"] == test_logger.name
    assert payload["message"] == "Sample structured message"
    assert payload["timestamp"].endswith("+00:00")
    assert payload["organization_id"] == str(org_id)
    assert payload["http_method"] == "GET"
    assert payload["status_code"] == 200
    assert payload["duration_ms"] == 12.5
    assert "request_id" not in payload


def test_json_formatter_includes_request_id_only_inside_context():
    test_logger, stream, _ = _make_isolated_json_logger()

    test_logger.info("outside request")
    with request_id_context("req-test-123"):
        test_logger.info("inside request")
    test_logger.info("after request")

    payloads = [json.loads(line) for line in stream.getvalue().splitlines() if line.strip()]
    assert len(payloads) == 3
    assert "request_id" not in payloads[0]
    assert payloads[1]["request_id"] == "req-test-123"
    assert "request_id" not in payloads[2]


def test_json_formatter_drops_arbitrary_extras_exceptions_and_sensitive_values():
    test_logger, stream, _ = _make_isolated_json_logger()
    secret_exc_msg = "postgresql://user:supersecret@db/prod"
    secret_email = "private@example.com"
    secret_prompt = "customer secret enquiry text"

    try:
        raise RuntimeError(secret_exc_msg)
    except RuntimeError:
        test_logger.error(
            "Sanitized failure",
            exc_info=True,
            extra={
                "error_type": "RuntimeError",
                "password": "should-not-appear",
                "authorization": "Bearer topsecret",
                "email": secret_email,
                "prompt": secret_prompt,
                "cookies": "uvpilot_session=abc",
                "arbitrary_nested": {"nested": "value"},
                "workflow_id": {"bad": "dict"},
                "duration_ms": float("nan"),
                "custom_attr": "should-not-appear",
            },
        )

    raw = stream.getvalue()
    assert "\n" not in raw.strip()
    payload = json.loads(raw)

    assert payload["error_type"] == "RuntimeError"
    for forbidden_key in (
        "password",
        "authorization",
        "email",
        "prompt",
        "cookies",
        "arbitrary_nested",
        "workflow_id",
        "duration_ms",
        "custom_attr",
        "exc_info",
        "exc_text",
        "stack_info",
        "processName",
    ):
        assert forbidden_key not in payload
    for forbidden_value in (
        secret_exc_msg,
        "supersecret",
        secret_email,
        secret_prompt,
        "topsecret",
    ):
        assert forbidden_value not in raw


def test_request_id_validation_rejects_malformed_and_oversized_values():
    assert is_valid_request_id("abc-123_XYZ.9") is True
    assert is_valid_request_id("") is False
    assert is_valid_request_id("a" * 65) is False
    assert is_valid_request_id("bad\nnewline") is False
    assert is_valid_request_id("bad\rheader") is False
    assert is_valid_request_id("has space") is False
    assert is_valid_request_id(123) is False

    with pytest.raises(ValueError, match="request_id"):
        set_request_id("invalid\nid")
    assert get_request_id() is None


def test_middleware_sets_server_request_id_ignores_untrusted_header_and_resets():
    client = TestClient(main_app)
    malformed_id = "evil\ninjected-log-line"
    oversized_id = "x" * 200

    resp_1 = client.get(
        "/api/v1/health?token=secret-query-token",
        headers={"X-Request-ID": malformed_id},
    )
    resp_2 = client.get(
        "/api/v1/health",
        headers={"X-Request-ID": oversized_id},
    )

    assert resp_1.status_code == 200
    assert resp_2.status_code == 200

    id_1 = resp_1.headers.get("X-Request-ID")
    id_2 = resp_2.headers.get("X-Request-ID")
    assert id_1 and id_2
    assert id_1 != id_2
    assert id_1 != malformed_id
    assert id_2 != oversized_id
    assert UUID(id_1).version == 4
    assert UUID(id_2).version == 4
    assert get_request_id() is None


def test_middleware_logs_json_without_query_string_and_resets_after_exception():
    test_app = FastAPI()
    test_app.add_middleware(RequestCorrelationMiddleware)

    stream = io.StringIO()
    handler = logging.StreamHandler(stream)
    handler.setFormatter(JsonLogFormatter())
    main_logger = logging.getLogger("app.main")
    prev_handlers = list(main_logger.handlers)
    prev_level = main_logger.level
    prev_propagate = main_logger.propagate
    main_logger.handlers = [handler]
    main_logger.setLevel(logging.INFO)
    main_logger.propagate = False

    secret_token = "query-secret-should-not-log"
    secret_exc = "internal-boom-secret"

    @test_app.get("/items/{item_id}")
    async def read_item(item_id: str):
        return {"item_id": item_id, "request_id": get_request_id()}

    @test_app.get("/boom")
    async def boom():
        raise RuntimeError(secret_exc)

    client = TestClient(test_app, raise_server_exceptions=False)
    try:
        ok_resp = client.get(
            f"/items/42?token={secret_token}",
            headers={"X-Request-ID": "spoofed-client-id"},
        )
        assert ok_resp.status_code == 200
        body = ok_resp.json()
        assert body["request_id"] == ok_resp.headers["X-Request-ID"]
        assert body["request_id"] != "spoofed-client-id"
        assert get_request_id() is None

        err_resp = client.get(
            f"/boom?secret={secret_token}",
            headers={"X-Request-ID": "spoofed-500-client-id"},
        )
        assert err_resp.status_code == 500
        assert err_resp.json() == {"detail": "Internal server error."}
        err_request_id = err_resp.headers.get("X-Request-ID")
        assert err_request_id
        assert err_request_id != "spoofed-500-client-id"
        assert UUID(err_request_id).version == 4
        assert get_request_id() is None
    finally:
        main_logger.handlers = prev_handlers
        main_logger.setLevel(prev_level)
        main_logger.propagate = prev_propagate

    raw = stream.getvalue()
    assert secret_token not in raw
    assert secret_exc not in raw
    assert "spoofed-client-id" not in raw
    assert "spoofed-500-client-id" not in raw

    payloads = [json.loads(line) for line in raw.splitlines() if line.strip()]
    assert len(payloads) == 2

    ok_log, err_log = payloads
    assert ok_log["message"] == "HTTP request completed"
    assert ok_log["request_id"] == ok_resp.headers["X-Request-ID"]
    assert ok_log["http_method"] == "GET"
    assert ok_log["route_path"] == "/items/{item_id}"
    assert ok_log["status_code"] == 200
    assert isinstance(ok_log["duration_ms"], float | int)

    assert err_log["message"] == "HTTP request failed"
    assert err_log["error_type"] == "RuntimeError"
    assert err_log["route_path"] == "/boom"
    assert err_log["status_code"] == 500
    assert err_log["request_id"] == err_request_id


def test_concurrent_requests_have_isolated_request_ids():
    test_app = FastAPI()
    test_app.add_middleware(RequestCorrelationMiddleware)

    @test_app.get("/concurrent/{idx}")
    async def concurrent_endpoint(idx: int):
        seen_before = get_request_id()
        await asyncio.sleep(0.01 if idx % 2 == 0 else 0.005)
        seen_after = get_request_id()
        assert seen_before == seen_after
        return {"idx": idx, "request_id": seen_after}

    async def run_all():
        import httpx

        transport = httpx.ASGITransport(app=test_app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as ac:
            responses = await asyncio.gather(*(ac.get(f"/concurrent/{idx}") for idx in range(12)))
        return responses

    responses = asyncio.run(run_all())
    seen_ids = set()
    for resp in responses:
        assert resp.status_code == 200
        header_id = resp.headers["X-Request-ID"]
        assert resp.json()["request_id"] == header_id
        seen_ids.add(header_id)

    assert len(seen_ids) == 12
    assert get_request_id() is None
