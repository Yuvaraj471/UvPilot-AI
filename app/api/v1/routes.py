from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Response, status
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core import scheduler as scheduler_module
from app.core.config import settings
from app.core.database import get_db

router = APIRouter()

DatabaseSession = Annotated[Session, Depends(get_db)]


class ReadinessChecks(BaseModel):
    """Read-only subsystem checks for readiness reporting."""

    database: Literal["available", "unavailable"]
    scheduler: Literal["running", "stopped"]
    automation_runner: Literal["unknown"]


class ReadinessResponse(BaseModel):
    """Readiness response distinguishing DB availability and scheduler state."""

    status: Literal["ready", "degraded", "not_ready"]
    application: str
    checks: ReadinessChecks


@router.get("/health", tags=["Health"])
async def health_check():
    """Return application health status."""

    return {
        "status": "healthy",
        "application": settings.APP_NAME,
        "environment": settings.APP_ENV,
    }


@router.get(
    "/health/ready",
    response_model=ReadinessResponse,
    tags=["Health"],
)
def readiness_check(db: DatabaseSession, response: Response):
    """Return read-only database and automation scheduler readiness state.

    Runner liveness is reported explicitly as ``unknown`` because the current
    architecture does not emit an independent runner heartbeat signal.
    """

    database_status: Literal["available", "unavailable"] = "available"
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        database_status = "unavailable"

    scheduler_status: Literal["running", "stopped"] = (
        "running" if scheduler_module.scheduler.running else "stopped"
    )

    if database_status == "unavailable":
        overall_status: Literal["ready", "degraded", "not_ready"] = "not_ready"
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    elif scheduler_status != "running":
        overall_status = "degraded"
    else:
        overall_status = "ready"

    return ReadinessResponse(
        status=overall_status,
        application=settings.APP_NAME,
        checks=ReadinessChecks(
            database=database_status,
            scheduler=scheduler_status,
            automation_runner="unknown",
        ),
    )


@router.get("/", tags=["API"])
async def api_root():
    """Return versioned API information."""

    return {
        "application": settings.APP_NAME,
        "version": "v1",
        "message": "UvPilot-AI API v1 is running",
    }
