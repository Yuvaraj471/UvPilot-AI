import time
from contextlib import asynccontextmanager
from uuid import uuid4

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.api.v1.agents import router as agents_router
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
from app.core.logging import get_logger, reset_request_id, set_request_id, setup_logging
from app.core.redis_clients import close_redis_clients
from app.core.scheduler import shutdown_scheduler, start_scheduler

setup_logging()
logger = get_logger(__name__)


def _safe_route_path(scope: Scope) -> str:
    """Return matched FastAPI route template without dynamic values or query strings."""

    route = scope.get("route")
    route_path = getattr(route, "path", None)
    if isinstance(route_path, str) and route_path:
        return route_path
    return "unmatched"


class RequestCorrelationMiddleware:
    """Assign a server-side request ID per HTTP request and log safe access metadata.

    Always generates a fresh server-side UUID4 request ID rather than trusting
    client-supplied X-Request-ID headers. Never logs query strings, headers,
    cookies, or request/response bodies.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        request_id = str(uuid4())
        token = set_request_id(request_id)
        start = time.perf_counter()
        status_code = 500
        response_started = False

        async def send_with_request_id(message: Message) -> None:
            nonlocal status_code, response_started
            if message["type"] == "http.response.start":
                response_started = True
                status_code = int(message["status"])
                headers = MutableHeaders(scope=message)
                headers["X-Request-ID"] = request_id
            await send(message)

        try:
            await self.app(scope, receive, send_with_request_id)
        except Exception as exc:
            duration_ms = round((time.perf_counter() - start) * 1000, 2)
            logger.error(
                "HTTP request failed",
                extra={
                    "http_method": scope.get("method", "UNKNOWN"),
                    "route_path": _safe_route_path(scope),
                    "status_code": 500 if not response_started else status_code,
                    "duration_ms": duration_ms,
                    "error_type": type(exc).__name__,
                },
            )
            if response_started:
                raise
            response = JSONResponse(
                status_code=500,
                content={"detail": "Internal server error."},
            )
            await response(scope, receive, send_with_request_id)
        else:
            duration_ms = round((time.perf_counter() - start) * 1000, 2)
            logger.info(
                "HTTP request completed",
                extra={
                    "http_method": scope.get("method", "UNKNOWN"),
                    "route_path": _safe_route_path(scope),
                    "status_code": status_code,
                    "duration_ms": duration_ms,
                },
            )
        finally:
            reset_request_id(token)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Manage application startup and shutdown."""

    logger.info("%s starting up", settings.APP_NAME)

    start_scheduler()

    try:
        yield
    finally:
        await shutdown_scheduler()
        close_redis_clients()
        logger.info("%s shutting down", settings.APP_NAME)


def create_app(*, app_env: str | None = None) -> FastAPI:
    """Create and configure the FastAPI application instance.

    OpenAPI schema and interactive documentation endpoints (/docs, /redoc,
    /openapi.json) are disabled automatically when running in production.
    """

    resolved_env = (app_env or settings.APP_ENV).lower().strip()
    is_production = resolved_env == "production"

    application = FastAPI(
        title=settings.APP_NAME,
        description="AI-powered business operations platform for small retail businesses.",
        version="0.1.0",
        debug=False if is_production else settings.DEBUG,
        openapi_url=None if is_production else f"{settings.API_V1_PREFIX}/openapi.json",
        docs_url=None if is_production else f"{settings.API_V1_PREFIX}/docs",
        redoc_url=None if is_production else f"{settings.API_V1_PREFIX}/redoc",
        lifespan=lifespan,
    )

    application.add_middleware(RequestCorrelationMiddleware)

    application.include_router(v1_router, prefix=settings.API_V1_PREFIX)
    application.include_router(organizations_router, prefix=settings.API_V1_PREFIX)
    application.include_router(team_router, prefix=settings.API_V1_PREFIX)
    application.include_router(organization_members_router, prefix=settings.API_V1_PREFIX)
    application.include_router(invitation_acceptance_router, prefix=settings.API_V1_PREFIX)
    application.include_router(invoices_router, prefix=settings.API_V1_PREFIX)
    application.include_router(expenses_router, prefix=settings.API_V1_PREFIX)
    application.include_router(payments_router, prefix=settings.API_V1_PREFIX)
    application.include_router(automation_executions_router, prefix=settings.API_V1_PREFIX)
    application.include_router(automations_router, prefix=settings.API_V1_PREFIX)
    application.include_router(auth_router, prefix=settings.API_V1_PREFIX)
    application.include_router(clients_router, prefix=settings.API_V1_PREFIX)
    application.include_router(leads_router, prefix=settings.API_V1_PREFIX)
    application.include_router(projects_router, prefix=settings.API_V1_PREFIX)
    application.include_router(tasks_router, prefix=settings.API_V1_PREFIX)
    application.include_router(analytics_router, prefix=settings.API_V1_PREFIX)
    application.include_router(agents_router, prefix=settings.API_V1_PREFIX)

    @application.get("/", tags=["Root"])
    async def root():
        """Return basic application information."""

        payload = {
            "application": settings.APP_NAME,
            "version": application.version,
            "message": "Welcome to UvPilot-AI API",
        }
        if not is_production:
            payload["docs"] = f"{settings.API_V1_PREFIX}/docs"
        return payload

    return application


app = create_app()
