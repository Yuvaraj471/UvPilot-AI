# UvPilot-AI Deployment & Operations Runbook

This guide covers containerized deployment with Docker Compose, safe PostgreSQL backup and restore procedures, and current production limitations.

> **Important:** Container packaging alone does **not** make a deployment production-secure. Review every item in [Security & Scaling Limitations](#security--scaling-limitations) before exposing this application publicly.

---

## 1. Prerequisites

- Docker Engine with Docker Compose v2/v5 (`docker compose`)
- A reverse proxy terminating TLS/HTTPS (e.g., Caddy, Nginx, or cloud load balancer) for any public deployment
- Secure secret values managed outside Git (never commit `.env` or `.env.local`)

---

## 2. Required Environment Variables (Names Only)

Configure these in the root `.env` file (starting from `.env.example`):

**Database & Compose**
- `POSTGRES_DB`
- `POSTGRES_USER`
- `POSTGRES_PASSWORD`
- `DATABASE_URL` *(used for local non-Compose runs pointing to `localhost:5433`; Compose overrides this internally for `migrate` and `backend` to reach `db:5432`)*

**Backend Core & Security**
- `SECRET_KEY` *(required in `APP_ENV=production`; min 32 chars, cryptographically random, no placeholder/repeated patterns — generate with `python -c "import secrets; print(secrets.token_urlsafe(32))"`)*
- `APP_ENV` *(set `production` in production deployments; automatically disables `/api/v1/docs`, `/api/v1/redoc`, and `/api/v1/openapi.json`)*
- `DEBUG` *(forced to `false` in Compose `backend` service)*
- `FRONTEND_URL` *(canonical public HTTPS origin for verification and invitation email links)*
- `ACCESS_TOKEN_EXPIRE_MINUTES` *(default `30`)*
- `INVITATION_EXPIRE_HOURS` *(default `72`)*
- `ALGORITHM` *(default `HS256`)*
- `LOG_LEVEL` *(default `INFO`)*
- `LOG_FORMAT` *(default `text` locally; Compose defaults to `json` for structured single-line UTC logs)*

**AI (Google Gemini)**
- `GEMINI_API_KEY`
- `GEMINI_MODEL` *(default `gemini-3.5-flash-lite`)*
- `GEMINI_TIMEOUT_SECONDS` *(default `30`)*
- `GEMINI_MAX_RETRIES` *(default `2`)*
- `GEMINI_MAX_OUTPUT_TOKENS` *(default `2048`)*

**Optional Auth & Email**
- `GOOGLE_CLIENT_ID` *(backend)*
- `NEXT_PUBLIC_GOOGLE_CLIENT_ID` *(frontend build arg, optional)*
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL`, `SMTP_FROM_NAME`, `SMTP_USE_TLS`
- `AUTOMATION_NOTIFICATIONS_ENABLED` *(defaults to `false`; opt-in SMTP delivery for automation `send_notification` actions)*

**Redis, Rate Limiting & AI Quotas**
- `REDIS_RATE_LIMIT_PASSWORD` *(password for the protected `noeviction` rate-limit/quota Redis instance)*
- `REDIS_AI_CACHE_PASSWORD` *(password for the isolated `allkeys-lru` AI cache Redis instance)*
- `RATE_LIMIT_ENABLED` *(defaults `false` locally, `true` in Compose; fails closed with HTTP `503` if Redis is unavailable)*
- `RATE_LIMIT_REDIS_URL` *(local non-Compose URL; Compose overrides internally)*
- `AI_CACHE_REDIS_URL` *(local non-Compose URL; Compose overrides internally)*
- `REDIS_SOCKET_TIMEOUT_SECONDS` *(default `2.0`)*
- `INTERNAL_PROXY_SECRET` *(required in `APP_ENV=production` and Docker Compose; min 32 chars, cryptographically random shared HMAC secret between Next.js BFF and FastAPI — generate with `python -c "import secrets; print(secrets.token_urlsafe(32))"`)*
- `AI_QUOTA_ENABLED` *(defaults `false` locally, `true` in Compose)*
- `AI_CACHE_ENABLED` *(defaults `false` locally, `true` in Compose)*
- `AI_ORG_PER_MINUTE_LIMIT` (`10`), `AI_USER_PER_MINUTE_LIMIT` (`5`), `AI_ORG_DAILY_LIMIT` (`50`), `AI_INSIGHTS_CACHE_TTL_SECONDS` (`900`)

**Automated Encrypted Off-Host Backups (`backup` profile)**
- `BACKUP_AGE_RECIPIENT` or `BACKUP_AGE_RECIPIENT_FILE` *(public `age1...` key ONLY — never mount or commit the private key)*
- `BACKUP_REMOTE_URI` *(provider-neutral rclone S3-compatible destination)*
- `BACKUP_RETENTION_DAILY` (`7`), `BACKUP_RETENTION_WEEKLY` (`4`), `BACKUP_RETENTION_MONTHLY` (`6`)
- `BACKUP_SECRETS_DIR` *(host directory mounted read-only at `/run/secrets`; apply `chmod 600` on secret files)*
- `RCLONE_CONFIG` *(path inside container, default `/run/secrets/rclone.conf`)*

**Frontend BFF**
- `PUBLIC_APP_ORIGIN` *(**required** in production; exact canonical origin such as `https://app.example.com` — the BFF fails closed with HTTP `500` if missing or invalid)*
- `TRUST_PROXY_HEADERS` *(set `"true"` only behind a trusted reverse proxy that overwrites `X-Forwarded-*` headers)*
- `FRONTEND_BIND` *(optional Compose host bind address; defaults to `127.0.0.1`)*

---

## 3. Docker Compose Architecture & Migration Flow

`docker-compose.yml` defines seven services on a private bridge network (`uvpilot_internal`) (with `backup` under an opt-in profile):

1. **`db` (`postgres:17-alpine`)** — persisted in named volume `uvpilot_postgres_data`, bound only to `127.0.0.1:5433:5432` for local developer access.
2. **`redis_rate_limit` (`redis:7-alpine`)** — password-protected (`--requirepass`), `noeviction`, `appendonly yes`, persisted in `uvpilot_redis_ratelimit_data`. Internal-only (no host port).
3. **`redis_ai_cache` (`redis:7-alpine`)** — password-protected (`--requirepass`), `allkeys-lru`, non-persistent (`--appendonly no`). Internal-only (no host port).
4. **`migrate` (one-shot)** — builds the backend image and runs `alembic upgrade head` once `db` is healthy. Exits `0` before `backend` starts.
5. **`backend` (single replica, private)** — waits for `db`, `redis_rate_limit`, and `redis_ai_cache` healthy plus `migrate` completed successfully. Runs `uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1`. Exposed only internally (`expose: ["8000"]`, no host port binding).
6. **`frontend` (publicly exposed service)** — waits for `backend` healthy. Runs Next.js standalone (`node server.js`) as non-root `nextjs` user and forwards BFF requests internally to `http://backend:8000/api/v1`.
7. **`backup` (`profiles: ["backup"]`, one-shot)** — runs `scripts/backup_postgres.sh` (`pg_dump -Fc` → `age` asymmetric encryption → S3-compatible upload via `rclone`). Never starts by default.

*(Local developer workflow `docker compose up -d db` continues to start PostgreSQL only.)*

---

## 4. Lifecycle Commands

### Build & Start Full Stack
```powershell
docker compose up -d --build
```

### Check Service Status & Logs
```powershell
docker compose ps
docker compose logs -f backend
docker compose logs -f frontend
docker compose logs migrate
```

### Health & Readiness Checks
```powershell
# Through the frontend BFF (no backend public port required)
curl http://127.0.0.1:3000/api/backend/health/ready
curl http://127.0.0.1:3000/login

# Internal backend health check inside the container
docker compose exec backend python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health').read().decode())"
```

### Apply Migrations Manually (when updating an already-running stack)
```powershell
docker compose run --rm migrate
```

### Rebuild & Update Application Images
```powershell
docker compose build backend frontend
docker compose run --rm migrate
docker compose up -d backend frontend
```

### Stop Services Without Deleting Data
```powershell
docker compose stop
```

### Full Shutdown (preserves named PostgreSQL volume)
```powershell
docker compose down
```
*(Do **not** pass `-v` unless you intentionally want to destroy `uvpilot_postgres_data`.)*

---

## 5. Backup & Restore Runbook (PostgreSQL)

No in-app backup scheduler runs inside FastAPI. Take manual backups before migrations or major upgrades, or invoke the one-shot `backup` Compose profile via host cron/systemd timer for automated encrypted off-host backups (see below).

### Create a Custom-Format Backup
```powershell
New-Item -ItemType Directory -Force -Path .\backups | Out-Null
$ts = Get-Date -Format "yyyyMMdd_HHmmss"
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > ".\backups\uvpilot_$ts.dump"
```
Verify the archive is non-empty and readable:
```powershell
docker compose exec -T db pg_restore --list < ".\backups\uvpilot_$ts.dump" | Select-Object -First 20
```

### Restore a Backup

> **WARNING:** `pg_restore --clean --if-exists` **overwrites and replaces** existing database objects and data in the target database. Always confirm the target database name, stop the `backend` service first, and take a fresh backup beforehand.

```powershell
# 1. Stop writers
docker compose stop backend frontend

# 2. Verify target database identity inside the container
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -t -A -c "SELECT current_database();"'

# 3. Restore (replace <backup_file.dump> with the verified archive path)
docker compose exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner --no-privileges' < ".\backups\<backup_file.dump>"

# 4. Verify schema revision and row counts
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT version_num FROM alembic_version;" -c "\dt"'

# 5. Restart application services
docker compose start backend frontend
```

---

### Automated Encrypted Off-Host Backups (`backup` Compose Profile)

> **Important:** The `backup` service is a **one-shot** profile that never starts automatically in local development and never runs inside FastAPI. No real cloud destination or credentials are included in this repository.

1. Generate an `age` keypair **offline**. Store the private identity key (`age-secret-key.txt`) offline / in KMS — **never** on the app host or inside any Docker image or Git commit.
2. Place only the **public** recipient key (`BACKUP_AGE_RECIPIENT=age1...`) and a `chmod 600` `rclone.conf` targeting your S3-compatible destination in `BACKUP_SECRETS_DIR` (e.g. `./secrets/backup`).
3. Run a backup manually (or via host cron / systemd timer):
```bash
docker compose --profile backup run --rm backup
```
Example host **cron** entry (daily at 02:00 UTC):
```cron
0 2 * * * cd /srv/uvpilot-ai && docker compose --profile backup run --rm backup >> /var/log/uvpilot-backup.log 2>&1
```
Example **systemd timer** (`/etc/systemd/system/uvpilot-backup.timer`):
```ini
[Unit]
Description=Daily encrypted UvPilot-AI PostgreSQL backup

[Timer]
OnCalendar=*-*-* 02:00:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
```
Backup retention pruning runs **only after** the new encrypted `.dump.age` archive is uploaded and verified by byte size.

### Periodic Restore Verification Drill

Run weekly or monthly against a **disposable** PostgreSQL 17 database (never `uvpilot_db` or `uvpilot_test_db` — [verify_backup_restore.sh](../scripts/verify_backup_restore.sh) explicitly refuses protected names):
```bash
# Example: start disposable postgres:17-alpine container, verify decryption + pg_restore + alembic_version, then remove it
docker run --rm --name uvpilot-restore-verify -e POSTGRES_DB=restore_verify_db -e POSTGRES_USER=verifier -e POSTGRES_PASSWORD=<temp> -d postgres:17-alpine
# Invoke verify_backup_restore.sh with BACKUP_AGE_IDENTITY_FILE (chmod 600) pointing to offline key
docker stop uvpilot-restore-verify
```

---

## 6. Troubleshooting Common Startup Failures

- **`migrate` fails immediately:** Check `docker compose logs migrate`. Common causes are missing `SECRET_KEY`/`GEMINI_API_KEY` in `.env`, mismatched `POSTGRES_PASSWORD`, or an already-broken migration state.
- **`frontend` BFF returns HTTP `500` on `POST`/`PATCH`/`DELETE`:** In `NODE_ENV=production`, `PUBLIC_APP_ORIGIN` must be set to the exact canonical scheme + host (+ non-default port) matching browser `Origin`/`Referer` headers.
- **`frontend` login cookie not persisted over plain HTTP:** `NODE_ENV=production` marks `uvpilot_session` as `Secure`. Terminate HTTPS in front of Compose (or use `npm run dev` locally over plain HTTP).
- **`backend` readiness returns `503` with `automation_runner: "stale"` or `"degraded"`:** The in-process runner has exceeded its `90s` heartbeat window or recorded `3` consecutive failures. Inspect `docker compose logs backend` for structured `error_type` entries. *(During the first `30s` after startup, `automation_runner` reports `"starting"`.)*

---

## 7. Security, Verification Matrix & Scaling Limitations

### Verification Status
| Capability | Status | Details |
| :--- | :--- | :--- |
| Runner heartbeat & readiness (`starting`/`healthy`/`degraded`/`stale`/`stopped`) | Tested locally | Verified with unit tests and live FastAPI + `AsyncIOScheduler` transitions (`200`/`503`). |
| Structured JSON logging & `X-Request-ID` propagation | Tested locally | Verified with stdlib JSON formatter, unhandled `500` handling, and BFF proxy relay tests. |
| Redis rate limiting, AI quotas & analytics cache | Tested with disposable infrastructure | Verified with live `redis:7-alpine` containers (password auth, concurrency, TTL expiry, `429`/`503`, cache isolation, request-frequency limit on cache hits). |
| Encrypted PostgreSQL backup & restore workflow | Tested with disposable infrastructure | Verified `pg_dump -Fc` → `age` → local `rclone` → decrypt → `pg_restore` into disposable PostgreSQL 17, plus failure scenarios. |
| Real off-host S3-compatible backup delivery | **Configured — requires real deployment credentials** | No external bucket/credentials are stored in this repo. Remote delivery is **not** verified until real storage credentials and `BACKUP_AGE_RECIPIENT` are provisioned. |
| Host cron / systemd backup schedule | **Configured — not externally verified** | Runbook examples provided; enable on the production host after verifying off-host delivery. |

### Limitations & Production Requirements
- **HTTPS required:** `Secure` session cookies require HTTPS in production (`NODE_ENV=production`).
- **Keep FastAPI and both Redis services private:** `app/main.py` does not register `CORSMiddleware` or `TrustedHostMiddleware`. Keep FastAPI (`8000`) and both Redis services (`6379`) unexposed on the private Docker network.
- **URL-safe Redis passwords:** Compose interpolates `REDIS_RATE_LIMIT_PASSWORD` and `REDIS_AI_CACHE_PASSWORD` directly into Redis URLs; use URL-safe characters (alphanumeric, `-`, `_`).
- **Single backend replica only:** APScheduler (60s dispatch, 15s runner) and the runner heartbeat are in-process with `--workers 1`. Do **not** scale `backend` above `1` replica until distributed scheduler coordination is implemented.
- **SMTP notifications off by default:** `AUTOMATION_NOTIFICATIONS_ENABLED=false` prevents accidental outbound emails; when enabled, ambiguous SMTP failures follow at-least-once delivery semantics.
- **External secret management & backup destination required:** Supply real secrets outside Git (`.env`, Docker/orchestrator secrets, `chmod 600` `rclone.conf`, offline `age` private identity key) and run periodic restore drills against disposable PostgreSQL 17 databases.
