import logging

from apscheduler.schedulers.asyncio import AsyncIOScheduler

from app.core.database import SessionLocal
from app.services.scheduled_trigger_service import (
    dispatch_due_scheduled_workflows,
)

logger = logging.getLogger(__name__)

scheduler = AsyncIOScheduler(timezone="UTC")


def dispatch_scheduled_workflows_job():
    """Dispatch scheduled workflows using an independent database session."""

    db = SessionLocal()

    try:
        executions = dispatch_due_scheduled_workflows(db)

        if executions:
            logger.info(
                "Dispatched %s scheduled automation executions.",
                len(executions),
            )
    except Exception:
        logger.exception("Scheduled automation dispatch failed.")
    finally:
        db.close()


def configure_scheduler():
    """Register recurring scheduled automation dispatch."""

    scheduler.add_job(
        dispatch_scheduled_workflows_job,
        trigger="interval",
        seconds=60,
        id="scheduled_automation_dispatch",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
