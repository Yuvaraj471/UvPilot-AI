from fastapi import APIRouter

from app.core.config import settings

router = APIRouter()


@router.get("/health", tags=["Health"])
async def health_check():
    """Return application health status."""

    return {
        "status": "healthy",
        "application": settings.APP_NAME,
        "environment": settings.APP_ENV,
    }


@router.get("/", tags=["API"])
async def api_root():
    """Return versioned API information."""

    return {
        "application": settings.APP_NAME,
        "version": "v1",
        "message": "UvPilot-AI API v1 is running",
    }
