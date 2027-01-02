# UvPilot-AI — Portfolio Demo Walkthrough

This guide provides a concise, reproducible walkthrough of **UvPilot-AI** using only implemented routes, real backend capabilities, and the established editorial brand system (warm ivory `#FBF8F3`, deep navy `#102038`, burnt orange `#C85A17`).

> **Scope note:** For public preview without signing in, the landing page (`/`) includes an interactive dashboard showcase with clearly labeled sample data. Authenticated screens under `/app` require a running FastAPI backend, PostgreSQL 17 database, and a verified user account.

---

## Prerequisites for a Live Demo

1. Start PostgreSQL, run migrations (`alembic upgrade head`), start the FastAPI backend (`uvicorn app.main:app --reload --host 127.0.0.1 --port 8000`), and start the Next.js frontend (`npm run dev` inside `frontend/`) — or use `docker compose up -d --build`.
2. Sign in at `/login` with a verified account (or register at `/register` and verify email).
3. Ensure the account belongs to at least one active organization (`owner` or `admin` role recommended to showcase approval and team-management flows).

---

## 1. Dashboard & Business Overview (`/app`)

- **What to show:**
  - KPI summary cards, date-range selector presets, and responsive navigation sidebar/mobile drawer.
  - Multi-currency **Financial Summary** bar chart (Recharts 3) grouped by original currency with zero cross-currency conversion.
  - Compact **AI Business Insights** snapshot and recent automations strip.
- **Key talking points:** Deterministic metrics come strictly from `GET /api/v1/analytics`; all authenticated requests flow through the Next.js BFF (`/api/backend/*`) using `HttpOnly` cookies so JWTs are never exposed to `localStorage`.

## 2. CRM & Lead Management (`/app/crm`)

- **What to show:**
  - Searchable, filterable **Leads** and **Clients** directories (desktop table + mobile card layouts).
  - Lead detail view (`/app/crm/leads/[leadId]`) and client detail view (`/app/crm/clients/[clientId]`).
  - **Convert Lead to Client** action (`POST /api/v1/leads/{id}/convert`).
- **Key talking points:** Role-gated mutations (`staff` read-only, `manager+` create/edit/convert, `admin/owner` delete) and transactional `lead.created` / `client.created` event dispatch.

## 3. Projects & Tasks (`/app/projects`)

- **What to show:**
  - URL-synced Projects & Tasks workspace tabs and filters.
  - Project detail page (`/app/projects/[projectId]`) with linked client, task list, priority/status badges, and member assignment.
- **Key talking points:** Transitioning a task from non-completed to `completed` emits a deduplicated `task.completed` event for automations.

## 4. Finance & Invoices (`/app/finance`)

- **What to show:**
  - Itemized draft invoice creation, editing, and issuing (`POST /api/v1/invoices/{id}/send`).
  - Invoice detail view (`/app/finance/invoices/[invoiceId]`) with full/partial payment recording.
  - Expenses tracking with optional project linking and irreversible voiding.
- **Key talking points:** Strict per-currency precision (including Indian `₹` grouping for `INR`) with no silent currency conversion.

## 5. Automation Workflows & Approvals (`/app/automations`, `/app/approvals`)

- **What to show:**
  - Workflow directory (`/app/automations`), workflow detail (`/app/automations/[workflowId]`), trigger types (manual, scheduled `60s`, and 6 business events), and activate/deactivate toggles.
  - Execution detail and paginated audit logs (`/app/automations/executions/[executionId]`).
  - **Approvals Queue** (`/app/approvals`) with `Needs Review` and `Decision History` tabs, mandatory rejection reasons, and server-enforced self-approval blocking.
- **Key talking points:** High-risk (`send_notification`) and medium-risk (`qualify_lead_ai`) actions pause at `awaiting_approval`. Background execution runs every `15s` with PostgreSQL `FOR UPDATE SKIP LOCKED` claiming and `180s` stale-lock recovery. SMTP delivery is opt-in (`AUTOMATION_NOTIFICATIONS_ENABLED=false` by default).

## 6. AI Agents & Business Insights (`/app/insights`)

- **What to show:**
  - **Insights tab** (`/app/insights?tab=insights`): on-demand Google Gemini executive briefing over aggregate `BusinessAnalyticsResponse` data with explicit data-scope disclosure and clipboard copy.
  - **AI Agents tab** (`/app/insights?tab=agents`): directory and interactive runner for all 5 specialized agents (**Insights**, **Lead**, **Project**, **Finance**, **Operations**).
- **Key talking points:** Advisory-only architecture — agents never mutate database records directly. Lead qualification (`lead_id` mode and `qualify_lead_ai` LangGraph action) excludes free-text `lead.notes` and direct PII fields. Protected by RBAC, Redis rate limits, single-point AI quotas, and safe `429`/`502`/`503`/`504` error mapping.

## 7. Organization, Account & Team Management (`/app/settings/team`)

- **What to show:**
  - **Team tab:** Active/inactive member summary cards, role/status management, **Invite member** drawer, and **Pending Invitations** table with **Resend** (token rotation + conditional row-locked rollback on SMTP failure) and **Revoke** (`ConfirmDialog`).
  - **Organization tab:** Organization profile editing and owner-only deactivation.
  - **Account tab:** Personal display-name editing (BFF `PATCH /api/auth/me` → FastAPI `PATCH /api/v1/auth/me`) and authenticated password change (BFF `POST /api/auth/change-password` → FastAPI `POST /api/v1/auth/change-password`) which revokes prior JWTs via `token_version`, clears `HttpOnly` cookies, and redirects to `/login?reason=password_changed`.
- **Key talking points:** Full multi-tenant isolation (`X-Organization-ID` + active membership), `admin` cannot invite/manage other `admin` members or invitations, and unsupported features (2FA/MFA, active session listing, email change, self-service account deletion) are transparently labeled unavailable.

---

## Captured Portfolio Screenshots

Genuine screenshots captured from a running local instance populated with isolated synthetic QA data are stored under `docs/images/qa/`:

- [x] `/app` — [Overview Dashboard (desktop `1440×900`)](images/qa/01-dashboard.png) & [Mobile (`390×844`)](images/qa/12-dashboard-mobile.png)
- [x] `/app/crm` — [Leads](images/qa/02-crm-leads.png) & [Clients](images/qa/03-crm-clients.png)
- [x] `/app/projects` — [Projects & Tasks workspace](images/qa/04-projects-tasks.png)
- [x] `/app/finance` — [Finance overview](images/qa/05-finance-overview.png) & [Draft invoices](images/qa/06-draft-invoices.png)
- [x] `/app/automations` & `/app/approvals` — [Workflows](images/qa/07-automations.png) & [Approvals queue](images/qa/08-approvals.png)
- [x] `/app/insights` — [AI Insights & 5 Specialized Agents](images/qa/09-ai-insights.png)
- [x] `/app/settings/team` — [Pending invitations](images/qa/10-team-settings.png) & [Account Settings](images/qa/11-account-settings.png)
