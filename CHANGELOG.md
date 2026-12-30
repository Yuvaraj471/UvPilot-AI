# Changelog

All notable changes to **UvPilot-AI** are documented in this file.

The format is inspired by [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

Changes below reflect the **frontend modernization committed to `main`** after the `v0.1.0-rc1` baseline (`M17.4`–`M17.13.4`). These changes are **unreleased** and are **not** included in the `v0.1.0-rc1` tag.

### Changed

- **Shared Design System & Responsive Application Shell:** Unified workspace framing with reusable UI primitives (`PageHeader`, `Breadcrumbs`, `StatCard`, `Input`, `Select`, `Textarea`, `FormField`, `ConfirmDialog`, `Pagination`, `Skeleton`, `JsonViewer`, and `ToastProvider`), grouped sidebar navigation, contextual header, RBAC-gated approval badge, and `#main-content` skip link.
- **Dashboard, CRM, Projects & Tasks:** Enhanced overview KPIs, attention panels, quick actions, and date-range toolbar; upgraded CRM leads/clients workspaces and client linked-invoice visibility; upgraded projects/tasks workspaces, completion progress bars, and live AI agent links.
- **AI Agents & Usage Visibility:** Added organization-scoped `AiUsageCard` inside `/app/insights?tab=agents` (RBAC-gated to `owner`/`admin`/`manager`) alongside the 5-agent directory and interactive runner experience.
- **Automation Workflows & Approvals:** Upgraded workflow/execution directories, execution detail views, approval queue presentation, JSON payload inspection (`JsonViewer`), and consistent status/readiness visibility.
- **Finance & Analytics:** Upgraded Finance workspace tabs (Invoices, Expenses, Payments) with multi-currency-safe page-scoped `StatCard` summaries, derived invoice remaining-balance cards (flagging overpaid/invalid values), print-clean invoice detail styling, accessible Recharts `role="img"` summary labels, and explicit source provenance labels (`Backend-reported analytics`, derived calculations, AI-generated recommendations).
- **Organization, Team & Account Settings:** Upgraded `/app/settings/team` with keyboard-accessible `Team`, `Organization`, and read-only `Account` tabs, member summary stats, organization ID copy feedback, and honest API capability status disclosures (no unsupported profile/password/session/2FA/deletion forms).
- **Loading, Error & Not-Found Boundaries:** Added consistent skeleton states, branded `not-found.tsx` (`44px` mobile recovery buttons), `error.tsx`, `global-error.tsx`, and `/app/loading.tsx` boundaries.
- **Responsive & Accessibility Hardening:** Improved mobile touch targets (`>= 44px` on primary controls, `Sheet`/`ConfirmDialog` close buttons, and 404 actions), fixed `390px` dashboard date-range preset clipping using a 2-column mobile grid with preserved desktop horizontal layout, improved `/login` keyboard Tab order (`Work email` → `Password` → `Forgot password?` → `Sign in`), extended global `prefers-reduced-motion` handling, added `role="region"` on toast notifications, and resolved all `react-hooks/refs` (`66`) and `react-hooks/preserve-manual-memoization` (`4`) React Compiler warnings.
- **BFF-Based Integration & Role-Aware Interfaces:** Preserved strict same-origin BFF proxying, `HttpOnly` cookies, zero browser-storage persistence, fail-closed `roleReady` permission guards, `AbortController` cancellation, and stale-response sequence protection across all workspaces.

### Validation (Post-RC1 Frontend Modernization on `main` — M17.13.4)

- **TypeScript (`npm run typecheck`):** PASS (`0` errors)
- **ESLint (`npm run lint`):** `0` errors, `84` warnings (`react-hooks/set-state-in-effect`)
- **Node tests (`node --test src/lib/__tests__/*.test.mjs`):** `117 passed, 0 failed, 0 skipped` (`54` suites)
- **Production build (`npm run build`):** PASS (`19/19` static pages)

*(These metrics apply to the unreleased post-`v0.1.0-rc1` commits on `main`; historical `v0.1.0-rc1` metrics remain unchanged below.)*

## [0.1.0-rc1] - 2026-12-30

First Release Candidate for UvPilot-AI — an AI-powered, multi-tenant business operations platform built with FastAPI, PostgreSQL 17, Redis 7, Google Gemini, LangGraph, and Next.js 16.5.3.

### Added

- **Organizations & Membership Management:** Multi-tenant workspaces, member directory, profile/role/status administration, email invitations and acceptance, organization deactivation, and active organization switching (`X-Organization-ID`).
- **Authentication & Account Recovery:** Registration with Argon2 password hashing (`pwdlib`), email verification and cooldown-throttled resend, password login, optional Google Sign-In, forgot-password flow with generic non-enumerating responses, single-use SHA-256-hashed password reset tokens with 30-minute expiry and PostgreSQL row locking, and atomic JWT revocation via `users.token_version` (`tv` claim).
- **CRM, Projects, Tasks & Finance:** Full CRUD for leads and clients (including lead-to-client conversion), projects and tasks with assignment and status/priority tracking, itemized invoices with draft editing and issuing, full/partial payment recording, expenses with project linking and irreversible voiding, and multi-currency display without cross-currency conversion.
- **Business Analytics & Usage Observability:** Period analytics aggregates (`GET /api/v1/analytics`), on-demand AI business briefings (`GET /api/v1/analytics/insights`), organization-scoped daily AI usage counters (`GET /api/v1/analytics/insights/usage`), and automation execution summary metrics (`GET /api/v1/automations/executions/summary`).
- **Release & Deployment Documentation:** Added [CHANGELOG.md](CHANGELOG.md), [docs/releases/v0.1.0-rc1.md](docs/releases/v0.1.0-rc1.md), and [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md).

### Security

- **Fail-Fast Production Secret Validation (`app/core/config.py`):** In `APP_ENV=production`, startup requires non-blank, non-placeholder, `>= 32`-character, high-entropy values for both `SECRET_KEY` and `INTERNAL_PROXY_SECRET`. `hide_input_in_errors=True` prevents Pydantic `ValidationError` tracebacks from leaking secrets or `.env` values.
- **Production OpenAPI Disablement (`app/main.py`):** `create_app()` disables `/api/v1/docs`, `/api/v1/redoc`, and `/api/v1/openapi.json`, forces `debug=False`, and omits `"docs"` from `GET /` when `APP_ENV=production` while preserving documentation endpoints in `development`/`testing`.
- **Distributed Rate Limiting & Fail-Closed Protection (`app/core/rate_limit.py`):** Atomic Redis Lua fixed-window limits on auth, invitation, AI Insights request frequency (`20/min/user`, including cache hits), and specialized agent requests (`20/min/user`). Fails closed with HTTP `503` when the protected Redis backend is unavailable.
- **AI Quotas & Safe Analytics Caching (`app/services/ai_usage_service.py`):** Atomic Redis Lua enforcement for org-per-minute (`10`), user-per-minute (`5`), and org-daily UTC (`50`) quotas, plus bounded `900s` org-isolated analytics-hash caching on the separate `allkeys-lru` Redis instance.
- **PII Minimization:** Excluded free-text `lead.notes`, `lead.name`, `lead.email`, `lead.phone`, and user IDs from both `qualify_lead_ai` and `POST /api/v1/agents/lead` (`lead_id` mode), requiring structured `source` or `company` fields.
- **BFF & Proxy Hardening:** Same-origin/CSRF checks, `HttpOnly` `SameSite=lax` session cookies (`Secure` in production), strict `POST`-only allowlist for `/api/backend/agents/{lead,project,finance,operations}`, bounded JSON request bodies (`413`), server-side `X-Request-ID` generation and safe relay, numeric `Retry-After` relay on `429`, and HMAC-SHA256-signed client IP propagation (`INTERNAL_PROXY_SECRET`).
- **Role-Based Access Control & Separation of Duties:** Active organization and membership checks (`owner`, `admin`, `manager`, `staff`), cross-organization `404` isolation, and server-enforced prevention of self-approval.
- **Structured Logging:** Configurable `LOG_FORMAT=text|json` with stdlib JSON formatter, explicit allowlisted scalar fields, and zero exception tracebacks or secrets in logs.

### Automation

- **Workflow Management & Execution Lifecycle:** Manual, event-configured, and scheduled workflows with `awaiting_approval`, `pending`, `running`, `completed`, `failed`, and `cancelled` states, immutable `action_snapshot` capture, approval/rejection with mandatory reasons, admin cancellation, manual retry, and paginated audit logs.
- **Transactional Business Event Dispatch:** All six `BusinessEvent` types (`lead.created`, `client.created`, `project.created`, `task.completed`, `invoice.created`, `payment.received`) dispatch atomically inside owning services (`commit=False`) with savepoint-guarded deduplication (`uq_automation_execution_event`).
- **Background Runner & Scheduler (`app/core/scheduler.py`, `app/services/automation_runner_service.py`):** APScheduler runs scheduled dispatch (`60s`) and execution runner (`15s`) in UTC with `FOR UPDATE SKIP LOCKED` claiming, ownership fencing, per-record error isolation, exponential backoff retries, bounded `180s` stale-lock recovery, thread-safe `RunnerHeartbeat`, and graceful bounded shutdown (`30s`).
- **Action Policies:** `read_business_data` (`low` risk, no approval), `qualify_lead_ai` (`medium` risk, human approval mandatory, advisory only), and `send_notification` (`high` risk, human approval mandatory, opt-in SMTP delivery via `AUTOMATION_NOTIFICATIONS_ENABLED=false` by default).

### AI Capabilities

- **Five Live Read-Only / Advisory AI Agents:**
  - `GET /api/v1/analytics/insights` — Insights Agent (`owner`, `admin`, `manager`, `staff`)
  - `POST /api/v1/agents/lead` — Lead Agent (`owner`, `admin`, `manager`)
  - `POST /api/v1/agents/project` — Project Agent (`owner`, `admin`, `manager`, `staff`)
  - `POST /api/v1/agents/finance` — Finance Agent (`owner`, `admin`, `manager`)
  - `POST /api/v1/agents/operations` — Operations Agent (`owner`, `admin`, `manager`)
- **Controlled LangGraph Integration (`qualify_lead_ai`):** Invokes the compiled `app/graph/lead_qualification_graph.py` state machine through the approval-gated automation runner. Enforces single-point AI quotas, fails permanently on exhausted quota (`ai_quota_exceeded`) to prevent retry storms inside the same quota window, fails closed and retryably on Redis outage (`ai_quota_unavailable`), validates structured output strictly, and performs zero CRM/notification mutations.
- **Safe Provider Error Mapping:** Classifies upstream Gemini/LangChain failures into safe `429`/`502`/`503`/`504` responses without leaking raw provider messages or keys.

### Frontend

- **Next.js 16.5.3 App Router & React 19 UI:** Strict TypeScript, Tailwind CSS v4, responsive desktop and mobile layouts, accessible form/dialog semantics, and zero browser-storage persistence for auth tokens or AI payloads.
- **Account Recovery UX:** `/forgot-password` and `/reset-password` routes with `Referrer-Policy: no-referrer`, immediate URL token scrubbing (`history.replaceState`), and BFF auth routes.
- **Interactive AI Agent Experience:** Updated 5-agent directory, detail drawer, and interactive `AgentRunnerSheet` with role gating (`staff` restricted to Project & Insights), schema-matched forms, loading states, duplicate-submit prevention, and distinct `429` quota vs `503` Redis-unavailable error banners.
- **Automation Observability & Controls:** Execution summary metrics strip, readiness status bar, cancellation and manual retry dialogs, and `qualify_lead_ai` workflow configuration with org-scoped lead selection, `insufficient_lead_context` warning, and approval/advisory disclosures.

### Infrastructure

- **Docker Compose Stack (`docker-compose.yml`):** Seven services (`db`, `redis_rate_limit`, `redis_ai_cache`, `migrate`, `backend`, `frontend`, and opt-in `backup` profile) on private network `uvpilot_internal`, enforcing required Redis passwords and `INTERNAL_PROXY_SECRET`.
- **Hardened Containers:** Non-root runtime users (`uvpilot` UID `10001` backend, `nextjs` UID `1001` frontend), single Uvicorn worker (`--workers 1`), `setuptools>=84.1.0`, and Next.js standalone build.
- **Isolated Redis Policies:** `redis_rate_limit` (`noeviction`, `appendonly yes`) separated from `redis_ai_cache` (`allkeys-lru`, `appendonly no`).
- **Health & Readiness:** `GET /api/v1/health` (liveness) and `GET /api/v1/health/ready` (`database`, `scheduler`, `automation_runner`: `starting`, `healthy`, `degraded`, `stale`, `stopped`; HTTP `503` on unhealthy states).
- **Encrypted Backup & Restore Tooling:** One-shot `backup` Compose profile (`scripts/backup_postgres.sh` with `pg_dump -Fc` → `age` asymmetric encryption → `rclone` upload + byte-size verification → retention pruning → plaintext cleanup) and `scripts/verify_backup_restore.sh` (explicitly refuses protected database names).
- **CI Pipeline (`.github/workflows/ci.yml`):** Seven jobs covering `backend`, `backend-security`, `postgres-integration`, `redis-integration`, `frontend`, `frontend-security`, and `docker`.

### Testing and Reliability

- **M13.5 Verified Checks:**
  - Backend: `ruff check app tests` passed, `black --check app tests` passed (`156` files), `pytest -q` passed (`866 passed, 0 failed, 15 skipped`).
  - Frontend: `npm run typecheck` passed, `npm run lint` passed (`0` errors, `155` unsuppressed React Compiler warnings), `node --test src/lib/__tests__/*.test.mjs` passed (`51/51`), `npm run build` passed (`19/19` static pages).
  - Docker & Production Security: Fresh rebuild of `backend`, `frontend`, `migrate`, and `backup` images succeeded; startup tests A–F passed with zero secret or `input_value` leakage; isolated `uvpilot-final-rc` Compose smoke test passed with OpenAPI endpoints returning `404` in production.
- **Earlier RC1 Live Integration Evidence (not re-run in M13.5):** Live PostgreSQL 17 integration suite (`11/11` passed, Alembic `8d4f2a9c1e30` upgrade/downgrade/upgrade cycle, concurrent password-reset race test), live Redis 7 integration suite (`4/4` passed), encrypted local backup/restore drill (`18` tables, exact row-count match), live 15s APScheduler runner checks, and authenticated browser QA (`1440×900` and `390×844`, `0px` horizontal overflow).

### Known Limitations

- Single backend replica (`--workers 1`) is required while APScheduler and `RunnerHeartbeat` run in-process.
- Redis unavailability fails closed with HTTP `503` for protected rate-limited endpoints and AI agents.
- Outbound SMTP automation notifications (`AUTOMATION_NOTIFICATIONS_ENABLED=false` by default) have at-least-once delivery semantics under ambiguous network timeouts.
- Free-text `enquiry` mode on `POST /api/v1/agents/lead` accepts caller-supplied text and relies on user warnings (no automated free-text PII redaction exists).
- Real external Google Gemini API, SMTP delivery, and S3-compatible off-host backup credentials have not been verified in production/staging.
- HTTPS termination and reverse proxy deployment require staging verification before public launch.
- `155` React Compiler ESLint warnings remain (`0` errors).
