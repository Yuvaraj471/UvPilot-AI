from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.api.v1.analytics import router as analytics_router
from app.api.v1.auth import router as auth_router
from app.api.v1.automation_executions import router as automation_executions_router
from app.api.v1.automations import router as automations_router
from app.api.v1.clients import router as clients_router
from app.api.v1.expenses import router as expenses_router
from app.api.v1.invoices import router as invoices_router
from app.api.v1.leads import router as leads_router
from app.api.v1.organization_members import invitation_acceptance_router
from app.api.v1.organization_members import router as organization_members_router
from app.api.v1.organizations import router as organizations_router
from app.api.v1.payments import router as payments_router
from app.api.v1.projects import router as projects_router
from app.api.v1.routes import router as v1_router
from app.api.v1.tasks import router as tasks_router
from app.api.v1.team import router as team_router
from app.core.config import settings
from app.core.logging import get_logger, setup_logging
from app.core.scheduler import configure_scheduler, scheduler

setup_logging()
logger = get_logger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Manage application startup and shutdown."""

    logger.info("%s starting up", settings.APP_NAME)

    configure_scheduler()
    scheduler.start()

    try:
        yield
    finally:
        scheduler.shutdown(wait=False)
        logger.info("%s shutting down", settings.APP_NAME)


app = FastAPI(
    title=settings.APP_NAME,
    description="AI-powered business operations platform for small retail businesses.",
    version="0.1.0",
    debug=settings.DEBUG,
    openapi_url=f"{settings.API_V1_PREFIX}/openapi.json",
    docs_url=f"{settings.API_V1_PREFIX}/docs",
    redoc_url=f"{settings.API_V1_PREFIX}/redoc",
    lifespan=lifespan,
)

app.include_router(v1_router, prefix=settings.API_V1_PREFIX)

app.include_router(
    organizations_router,
    prefix=settings.API_V1_PREFIX,
)

app.include_router(
    team_router,
    prefix=settings.API_V1_PREFIX,
)

app.include_router(
    organization_members_router,
    prefix=settings.API_V1_PREFIX,
)

app.include_router(
    invitation_acceptance_router,
    prefix=settings.API_V1_PREFIX,
)

app.include_router(
    invoices_router,
    prefix=settings.API_V1_PREFIX,
)

app.include_router(
    expenses_router,
    prefix=settings.API_V1_PREFIX,
)

app.include_router(
    payments_router,
    prefix=settings.API_V1_PREFIX,
)

app.include_router(
    automation_executions_router,
    prefix=settings.API_V1_PREFIX,
)

app.include_router(
    automations_router,
    prefix=settings.API_V1_PREFIX,
)

app.include_router(
    auth_router,
    prefix=settings.API_V1_PREFIX,
)

app.include_router(
    clients_router,
    prefix=settings.API_V1_PREFIX,
)

app.include_router(
    leads_router,
    prefix=settings.API_V1_PREFIX,
)

app.include_router(
    projects_router,
    prefix=settings.API_V1_PREFIX,
)

app.include_router(
    tasks_router,
    prefix=settings.API_V1_PREFIX,
)

app.include_router(
    analytics_router,
    prefix=settings.API_V1_PREFIX,
)


@app.get("/", tags=["Root"])
async def root():
    """Return basic application information."""

    return {
        "application": settings.APP_NAME,
        "version": app.version,
        "message": "Welcome to UvPilot-AI API",
        "docs": f"{settings.API_V1_PREFIX}/docs",
    }
