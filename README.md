# UvPilot-AI

**AI-Powered Business Operations Management Platform**

UvPilot-AI is an AI-powered business operations platform designed to help small retail businesses manage customers, employees, projects, finances, and repetitive workflows through specialized AI agents.

## Core Objectives

- Centralize daily business operations.
- Automate repetitive administrative workflows.
- Manage customer relationships and leads.
- Coordinate employees, projects, and tasks.
- Generate actionable business insights.
- Provide controlled AI assistance with human approval for consequential actions.

## Technology Stack

| Component | Technology |
|---|---|
| Frontend | Next.js |
| Backend | FastAPI |
| Database | PostgreSQL |
| ORM | SQLAlchemy |
| Migrations | Alembic |
| Validation | Pydantic |
| AI Model | Google Gemini |
| Agent Framework | LangChain |
| Orchestration | LangGraph |
| Testing | Pytest |
| Version Control | Git |

## Architecture

```text
UvPilot-AI/
├── app/
│   ├── agents/
│   ├── core/
│   ├── graph/
│   ├── models/
│   ├── schemas/
│   ├── services/
│   └── tools/
├── data/
│   └── sample/
├── docs/
├── tests/
├── pyproject.toml
├── .env.example
├── .gitignore
└── README.md
```

## Planned AI Agents

- CRM Agent
- Task Management Agent
- Finance Agent
- Analytics Agent
- Automation Agent

## Development Roadmap

The project follows a 20-day implementation plan:

1. Repository and project foundation
2. Database models and migrations
3. Authentication and permissions
4. Client and lead management
5. Project and task management
6. Team and financial management
7. Automation engine foundation
8. Triggers, scheduling, and execution history
9. LangChain tools and Gemini integration
10. LangGraph orchestrator
11. Specialized AI agents
12. Policy engine and human approvals
13. Business intelligence
14. Next.js frontend foundation
15. Core management screens
16. Automation Center
17. Dashboard and analytics
18. Full integration
19. Testing, security, and bug fixes
20. Deployment and portfolio release

## Engineering Standards

- Clean architecture and modular code.
- Pydantic validation and typed schemas.
- Database migrations using Alembic.
- Secure authentication and business-level data isolation.
- Structured logging and error handling.
- Unit and integration testing.
- Agent evaluation using realistic business scenarios.
- Automation retries and duplicate-execution protection.
- Human approval for consequential actions.
- Professional Git history and documentation.

## Initial Setup

### Requirements

- Python 3.11+
- Node.js LTS
- PostgreSQL
- Git

### Backend Setup

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -e ".[dev]"
```

### Environment Configuration

Copy `.env.example` to `.env` and configure the required credentials.

Never commit `.env` or expose API keys.

## Project Status

**Current Phase:** Day 1 — Project Foundation

**Development Status:** Initial configuration

## Project Vision

Build a reliable, secure, and extensible AI-powered business operations platform that helps small businesses operate more efficiently through intelligent automation and coordinated AI agents.