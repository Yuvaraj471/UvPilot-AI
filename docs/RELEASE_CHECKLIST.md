# UvPilot-AI Release & Deployment Checklist (`v0.1.0-rc1`)

> **WARNING:** Completing items on this checklist does **NOT** authorize deployment, Git commits, tagging, or pushing. Explicit human release approval is required before any release or production deployment action.

---

## A. Before Release

- [ ] Review all source changes in the working tree (confirm no unintended files, debug code, or stray edits).
- [ ] Review [CHANGELOG.md](../CHANGELOG.md) and [docs/releases/v0.1.0-rc1.md](releases/v0.1.0-rc1.md) for accuracy against implemented features.
- [ ] Confirm local environment files (`.env`, `frontend/.env.local`) and secrets are excluded from Git and never logged.
- [ ] Verify required production environment variable **names** match [docs/DEPLOYMENT.md](DEPLOYMENT.md) and `.env.example`.
- [ ] Generate cryptographically random `SECRET_KEY` (`>= 32` chars; `python -c "import secrets; print(secrets.token_urlsafe(32))"`).
- [ ] Generate cryptographically random `INTERNAL_PROXY_SECRET` (`>= 32` chars, shared between `backend` and `frontend` BFF).
- [ ] Generate strong URL-safe passwords for `POSTGRES_PASSWORD`, `REDIS_RATE_LIMIT_PASSWORD`, and `REDIS_AI_CACHE_PASSWORD`.
- [ ] Configure `APP_ENV=production`, `DEBUG=false`, `LOG_FORMAT=json`, `FRONTEND_URL=https://<domain>`, and `PUBLIC_APP_ORIGIN=https://<domain>`.
- [ ] Configure HTTPS/TLS termination and reverse proxy forwarding (`TRUST_PROXY_HEADERS=true` only when the proxy overwrites `X-Forwarded-*`).
- [ ] Verify PostgreSQL 17 is private (no public port binding) and take a pre-upgrade custom-format backup.
- [ ] Verify both isolated Redis 7 services are configured (`redis_rate_limit`: `noeviction` + `appendonly yes`; `redis_ai_cache`: `allkeys-lru` + `appendonly no`; both password-protected and internal-only).
- [ ] Provision `GEMINI_API_KEY` (and confirm model/timeout/token/quota limits).
- [ ] Configure SMTP settings if verification, invitation, password-reset, or notification emails are required (leave `AUTOMATION_NOTIFICATIONS_ENABLED=false` unless outbound automation emails are approved).
- [ ] Configure external S3-compatible off-host backup destination (`BACKUP_REMOTE_URI`) and `chmod 600` `rclone.conf` inside `BACKUP_SECRETS_DIR`.
- [ ] Generate the `age` encryption keypair offline; store the private identity key offline / in KMS and mount **only** the public `age1...` recipient key on the application host.

---

## B. Deployment

- [ ] Build fresh production Docker images (`docker compose build backend frontend migrate` and `docker compose --profile backup build backup`).
- [ ] Validate Compose configuration (`docker compose config --quiet` and `docker compose --profile backup config --quiet`).
- [ ] Confirm `backend` remains at **1 replica** (`--workers 1`) and runs non-root (`uvpilot` UID `10001`), and `frontend` runs non-root (`nextjs` UID `1001`).
- [ ] Run database migrations via `docker compose run --rm migrate` and confirm Alembic reaches `8d4f2a9c1e30`.
- [ ] Start services (`docker compose up -d`).
- [ ] Verify `db`, `redis_rate_limit`, `redis_ai_cache`, `backend`, and `frontend` all report `healthy` (`docker compose ps`).
- [ ] Confirm `db`, `redis_rate_limit`, `redis_ai_cache`, and `backend` expose no unintended public ports.
- [ ] Verify liveness (`GET /api/v1/health` internal → `200`, `environment: "production"`).
- [ ] Verify readiness (`GET /api/backend/health/ready` → `200`, `database: "available"`, `scheduler: "running"`, `automation_runner: "healthy"`, `X-Request-ID` present).
- [ ] Verify frontend `/` and `/login` load over HTTPS with `Secure`, `HttpOnly`, `SameSite=lax` session cookies.
- [ ] Verify BFF security: unauthenticated `/api/backend/leads` and `POST /api/backend/agents/lead` return `401`; non-`POST` requests to `/api/backend/agents/lead` return `405`; cross-origin state-changing requests return `403`.
- [ ] Verify production OpenAPI endpoints return `404` (`/api/v1/docs`, `/api/v1/redoc`, `/api/v1/openapi.json`) and `GET /` omits `"docs"`.
- [ ] Inspect backend and frontend startup logs to verify structured JSON output and **zero** leaked secrets, tokens, or credentials.

---

## C. Post-Deployment

- [ ] Verify APScheduler 60s scheduled dispatch job is running without errors.
- [ ] Verify 15s automation runner processes a harmless `read_business_data` execution end-to-end.
- [ ] Verify both Redis services require authentication (`NOAUTH` without password) and remain isolated.
- [ ] Verify organization isolation across two test organizations (`X-Organization-ID` and cross-org `404` responses).
- [ ] Verify RBAC enforcement (`staff` blocked from `lead`/`finance`/`operations` agents and admin mutations; self-approval blocked).
- [ ] Run a test encrypted off-host backup (`docker compose --profile backup run --rm backup`) and verify the uploaded `.dump.age` archive exists with matching byte size.
- [ ] Run `scripts/verify_backup_restore.sh` against a **disposable** PostgreSQL 17 database (never a protected database) and confirm Alembic revision and row counts match.
- [ ] Enable host cron or systemd timer for scheduled backups only after off-host upload and restore verification succeed.
- [ ] Monitor structured logs, HTTP `429`/`503`/`5xx` rates, readiness alerts, memory limits, and disk usage.

---

## D. Release Approval

- [ ] Confirm automated backend results (`ruff`, `black --check`, `pytest -q`, plus CI `postgres-integration` and `redis-integration` jobs).
- [ ] Confirm automated frontend results (`typecheck`, `lint`, `node --test`, `build`).
- [ ] Confirm all known limitations in [docs/releases/v0.1.0-rc1.md](releases/v0.1.0-rc1.md) are reviewed and accepted by stakeholders.
- [ ] Confirm all external production prerequisites (secrets, HTTPS, Gemini, SMTP, S3 off-host backups, offline `age` key) are provisioned and verified in staging.
- [ ] Obtain explicit written release approval from the project owner.
- [ ] **Only after approval:** stage approved changes, create commits, tag `v0.1.0-rc1`, and push according to release policy.
