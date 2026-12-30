# Security Policy

Thank you for helping keep **UvPilot-AI** and its users safe. This is a solo-maintained, open-source project currently in pre-production / release-candidate development.

## Supported Versions

Security fixes are applied on a best-effort basis to the latest commit on `main`. Older commits and historical snapshots are not actively patched.

| Version / Branch | Supported |
| :--- | :--- |
| `main` (latest) | Yes (best effort) |
| `v0.1.0-rc1` | Historical release-candidate tag (upgrade to latest `main` for fixes) |
| Older commits | No |

## Scope

This policy covers security vulnerabilities affecting:

- **Backend API (`app/`):** FastAPI endpoints under `/api/v1`, validation, error handling, and configuration/startup checks.
- **Frontend & BFF (`frontend/`):** Next.js App Router pages, same-origin BFF proxy routes (`/api/auth/*`, `/api/backend/*`), CSRF/origin enforcement, and cookie handling.
- **Authentication, Authorization & Multi-Tenancy:** Registration, email verification, password reset, JWT issuance/revocation (`token_version`), Google Sign-In, `X-Organization-ID` tenant isolation, and `owner`/`admin`/`manager`/`staff` RBAC.
- **Workflow Automations & Approvals:** Trigger dispatch, execution lifecycle, approval/rejection separation of duties, and background runner behavior.
- **AI Integrations:** Specialized AI agent endpoints (`/api/v1/agents/*`), analytics insights (`/api/v1/analytics/insights`), LangGraph `qualify_lead_ai`, PII minimization, and Redis quota/rate-limit fail-closed handling.
- **Deployment & CI:** `Dockerfile`, `docker-compose.yml`, backup/restore scripts (`scripts/`), and `.github/workflows/`.

## How to Report a Vulnerability

**Please do not open a public GitHub issue, pull request, or discussion containing vulnerability details, proof-of-concept exploits, or unpatched attack paths.**

1. **Preferred — GitHub Private Vulnerability Reporting:** When enabled on this repository, submit a report privately through the repository **Security → Advisories → Report a vulnerability** page: https://github.com/Yuvaraj471/UvPilot-AI/security/advisories
2. **Fallback:** If private vulnerability reporting is not currently available, contact the repository maintainer (`Yuvaraj471`) privately through an appropriate GitHub channel to request a private reporting path before sharing technical details.

## What to Include (and What Never to Include)

Helpful details for triage:

- Affected component, route, or file path (for example: `backend`, `frontend/bff`, `auth`, `automations`, `ai`, `docker`, or `ci`).
- Affected role (`owner`, `admin`, `manager`, `staff`, or unauthenticated).
- Clear reproduction steps or expected vs. actual behavior.
- Safe correlation metadata only (such as `X-Request-ID`, HTTP status code, or UTC timestamp).

**Never include** any of the following in a report:

- Passwords, JWTs, password-reset tokens, invitation tokens, or session cookies.
- API keys, SMTP credentials, Redis/PostgreSQL passwords, or `.env` / `.env.local` contents.
- Real customer records, personal emails, phone numbers, or other sensitive personal information.

## Disclosure & Review Process

- Please keep suspected vulnerability details private until a fix or mitigation has been coordinated and released.
- Because UvPilot-AI is solo-maintained, reports are reviewed on a best-effort basis without a guaranteed response or remediation SLA.
- Once received, the maintainer will aim to acknowledge the report, assess severity and scope, work on a fix or mitigation, and coordinate public disclosure (if appropriate) after remediation.
