import logging

from apscheduler.schedulers.asyncio import AsyncIOScheduler

from app.core.database import SessionLocal
from app.services.automation_runner_service import run_pending_executions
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
        db.rollback()
        logger.exception("Scheduled automation dispatch failed.")
    finally:
        db.close()


def run_pending_executions_job():
    """Process one automation execution runner cycle using short-lived sessions."""

    try:
        summary = run_pending_executions(session_factory=SessionLocal)

        if any(
            (
                summary.recovered_count,
                summary.claimed_count,
                summary.cancelled_count,
                summary.failed_count,
            )
        ):
            logger.info(
                "Automation runner tick completed "
                "(recovered=%s claimed=%s completed=%s retried=%s "
                "failed=%s cancelled=%s ownership_lost=%s).",
                summary.recovered_count,
                summary.claimed_count,
                summary.completed_count,
                summary.retried_count,
                summary.failed_count,
                summary.cancelled_count,
                summary.ownership_lost_count,
            )
    except Exception as exc:
        logger.error(
            "Automation execution runner tick failed (error_type=%s).",
            type(exc).__name__,
        )


def configure_scheduler():
    """Register recurring scheduled automation dispatch and runner jobs."""

    scheduler.add_job(
        dispatch_scheduled_workflows_job,
        trigger="interval",
        seconds=60,
        id="scheduled_automation_dispatch",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )

    scheduler.add_job(
        run_pending_executions_job,
        trigger="interval",
        seconds=15,
        id="automation_execution_runner",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
