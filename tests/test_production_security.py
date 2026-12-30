from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core import rate_limit
from app.core.config import MIN_PRODUCTION_SECRET_LENGTH, Settings
from app.main import create_app

STRONG_KEY_A = "K9mP2xQ7vL4nR8wT1yB6jF3hD5cN0zAsU7eG4pM2kX9"
STRONG_KEY_B = "V3rT8nM1qW6zC4xL9pK2jH7gF5dS0bN8yA3eR6uI1oP"

BASE_ENV = {
    "DATABASE_URL": "postgresql+psycopg://u:p@127.0.0.1:5432/test_db",
    "GEMINI_API_KEY": "test-gemini-key-unused",
}


def _make_settings(**overrides):
    data = {**BASE_ENV, **overrides}
    # Ignore any developer .env file so tests are completely isolated and deterministic.
    return Settings(_env_file=None, **data)


class TestProductionSecretKeyValidation:
    def test_valid_strong_production_secrets_accepted(self):
        cfg = _make_settings(
            APP_ENV="production",
            SECRET_KEY=STRONG_KEY_A,
            INTERNAL_PROXY_SECRET=STRONG_KEY_B,
        )
        assert cfg.APP_ENV == "production"
        assert cfg.SECRET_KEY.get_secret_value() == STRONG_KEY_A
        assert cfg.INTERNAL_PROXY_SECRET is not None
        assert cfg.INTERNAL_PROXY_SECRET.get_secret_value() == STRONG_KEY_B

    @pytest.mark.parametrize(
        "bad_key",
        [
            "",
            "   ",
            "short-secret",
            "x" * (MIN_PRODUCTION_SECRET_LENGTH - 1),
            "replace_with_a_secure_random_secret",
            "change_me_to_something_longer_than_32_chars",
            "ci-dummy-secret-key-not-for-production",
            "placeholder-secret-value-1234567890",
            "your_secret_key_for_local_testing_1234",
            "a" * 48,
            "0123" * 12,
            "Ab12Cd34" * 6,
            "K9mP2xQ7vL4nR8wT" * 2,
        ],
    )
    def test_invalid_production_secret_key_rejected_without_leaking_value(self, bad_key):
        with pytest.raises(ValidationError) as exc_info:
            _make_settings(
                APP_ENV="production",
                SECRET_KEY=bad_key,
                INTERNAL_PROXY_SECRET=STRONG_KEY_B,
            )
        err_text = str(exc_info.value)
        assert "SECRET_KEY" in err_text
        assert "input_value" not in err_text
        assert "DATABASE_URL" not in err_text
        if bad_key.strip():
            assert bad_key not in err_text

    def test_development_and_testing_remain_compatible(self):
        for env_name in ("development", "testing"):
            cfg = _make_settings(
                APP_ENV=env_name,
                SECRET_KEY="short-dev-key",
                INTERNAL_PROXY_SECRET=None,
            )
            assert cfg.APP_ENV == env_name
            assert cfg.INTERNAL_PROXY_SECRET is None


class TestProductionInternalProxySecretValidation:
    def test_missing_production_proxy_secret_rejected(self):
        with pytest.raises(ValidationError) as exc_info:
            _make_settings(
                APP_ENV="production",
                SECRET_KEY=STRONG_KEY_A,
            )
        assert "INTERNAL_PROXY_SECRET" in str(exc_info.value)

    @pytest.mark.parametrize(
        "bad_secret",
        [
            "",
            "   ",
            "short",
            "p" * (MIN_PRODUCTION_SECRET_LENGTH - 1),
            "change_me_proxy_secret_value_123456",
            "example-proxy-secret-value-1234567890",
            "z" * 40,
            "12ab" * 10,
        ],
    )
    def test_invalid_production_proxy_secret_rejected_without_leaking_value(self, bad_secret):
        with pytest.raises(ValidationError) as exc_info:
            _make_settings(
                APP_ENV="production",
                SECRET_KEY=STRONG_KEY_A,
                INTERNAL_PROXY_SECRET=bad_secret,
            )
        err_text = str(exc_info.value)
        assert "INTERNAL_PROXY_SECRET" in err_text
        assert "input_value" not in err_text
        assert "DATABASE_URL" not in err_text
        if bad_secret.strip():
            assert bad_secret not in err_text

    def test_hmac_signature_and_timestamp_validation_preserved(self, monkeypatch):
        import hashlib
        import hmac

        monkeypatch.setattr(
            rate_limit.settings,
            "INTERNAL_PROXY_SECRET",
            SimpleNamespace(get_secret_value=lambda: STRONG_KEY_B),
        )
        now = 1_700_000_000
        ip = "203.0.113.42"
        sig = hmac.new(
            STRONG_KEY_B.encode("utf-8"),
            f"{now}:{ip}".encode("ascii"),
            hashlib.sha256,
        ).hexdigest()

        def _req(headers):
            return SimpleNamespace(headers=headers, client=SimpleNamespace(host="127.0.0.1"))

        valid_id = rate_limit.resolve_trusted_client_identity(
            _req(
                {
                    rate_limit.PROXY_CLIENT_IP_HEADER: ip,
                    rate_limit.PROXY_CLIENT_TS_HEADER: str(now),
                    rate_limit.PROXY_CLIENT_SIG_HEADER: sig,
                }
            ),
            now_epoch=now,
        )
        assert valid_id.startswith("ip:")

        # Expired timestamp falls back safely to peer address.
        stale_id = rate_limit.resolve_trusted_client_identity(
            _req(
                {
                    rate_limit.PROXY_CLIENT_IP_HEADER: ip,
                    rate_limit.PROXY_CLIENT_TS_HEADER: str(now),
                    rate_limit.PROXY_CLIENT_SIG_HEADER: sig,
                }
            ),
            now_epoch=now + rate_limit.MAX_PROXY_SIGNATURE_SKEW_SECONDS + 5,
        )
        assert stale_id.startswith("peer:")

        # Tampered signature falls back safely to peer address.
        bad_sig_id = rate_limit.resolve_trusted_client_identity(
            _req(
                {
                    rate_limit.PROXY_CLIENT_IP_HEADER: ip,
                    rate_limit.PROXY_CLIENT_TS_HEADER: str(now),
                    rate_limit.PROXY_CLIENT_SIG_HEADER: "0" * 64,
                }
            ),
            now_epoch=now,
        )
        assert bad_sig_id.startswith("peer:")


class TestProductionOpenApiExposure:
    def test_production_disables_docs_redoc_and_openapi_but_keeps_health(self):
        prod_app = create_app(app_env="production")
        assert prod_app.debug is False
        assert prod_app.docs_url is None
        assert prod_app.redoc_url is None
        assert prod_app.openapi_url is None

        client = TestClient(prod_app)
        assert client.get("/api/v1/docs").status_code == 404
        assert client.get("/api/v1/redoc").status_code == 404
        assert client.get("/api/v1/openapi.json").status_code == 404

        root_res = client.get("/")
        assert root_res.status_code == 200
        assert "docs" not in root_res.json()

        health_res = client.get("/api/v1/health")
        assert health_res.status_code == 200
        assert health_res.json()["status"] == "healthy"

    def test_development_keeps_docs_redoc_and_openapi_enabled(self):
        dev_app = create_app(app_env="development")
        client = TestClient(dev_app)

        assert client.get("/api/v1/docs").status_code == 200
        assert client.get("/api/v1/redoc").status_code == 200
        schema_res = client.get("/api/v1/openapi.json")
        assert schema_res.status_code == 200
        assert "paths" in schema_res.json()

        root_res = client.get("/")
        assert root_res.status_code == 200
        assert root_res.json()["docs"] == "/api/v1/docs"
