import asyncio
import logging
import math
import threading
from contextlib import contextmanager

from apscheduler.schedulers import SchedulerNotRunningError
from apscheduler.schedulers.asyncio import AsyncIOScheduler

from app.core.database import SessionLocal
from app.services.automation_runner_service import run_pending_executions
from app.services.scheduled_trigger_service import (
    dispatch_due_scheduled_workflows,
)

logger = logging.getLogger(__name__)

DEFAULT_SHUTDOWN_TIMEOUT_SECONDS = 30.0

scheduler = AsyncIOScheduler(timezone="UTC")

_state_lock = threading.Lock()
_shutdown_event = threading.Event()
_idle_event = threading.Event()
_idle_event.set()
_inflight_count = 0
_scheduler_shutdown_claimed = False


def reset_shutdown_state() -> None:
    """Clear shutdown flags before starting the scheduler."""

    global _scheduler_shutdown_claimed

    with _state_lock:
        _shutdown_event.clear()
        _scheduler_shutdown_claimed = False


@contextmanager
def _track_inflight_job():
    """Prevent new jobs after shutdown starts and track active thread execution."""

    global _inflight_count

    with _state_lock:
        if _shutdown_event.is_set():
            acquired = False
        else:
            _inflight_count += 1
            _idle_event.clear()
            acquired = True

    if not acquired:
        yield False
        return

    try:
        yield True
    finally:
        with _state_lock:
            _inflight_count = max(_inflight_count - 1, 0)
            if _inflight_count == 0:
                _idle_event.set()


def dispatch_scheduled_workflows_job():
    """Dispatch scheduled workflows using an independent database session."""

    with _track_inflight_job() as acquired:
        if not acquired:
            return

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

    with _track_inflight_job() as acquired:
        if not acquired:
            return

        try:
            summary = run_pending_executions(
                session_factory=SessionLocal,
                should_stop=_shutdown_event.is_set,
            )

            if any(
                (
                    summary.recovered_count,
                    summary.claimed_count,
                    summary.cancelled_count,
                    summary.failed_count,
                    summary.released_count,
                )
            ):
                logger.info(
                    "Automation runner tick completed "
                    "(recovered=%s claimed=%s completed=%s retried=%s "
                    "failed=%s cancelled=%s ownership_lost=%s released=%s).",
                    summary.recovered_count,
                    summary.claimed_count,
                    summary.completed_count,
                    summary.retried_count,
                    summary.failed_count,
                    summary.cancelled_count,
                    summary.ownership_lost_count,
                    summary.released_count,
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


def start_scheduler() -> None:
    """Configure and start the scheduler with shutdown state cleared."""

    reset_shutdown_state()
    configure_scheduler()
    if not scheduler.running:
        scheduler.start()


async def shutdown_scheduler(
    timeout_seconds: float = DEFAULT_SHUTDOWN_TIMEOUT_SECONDS,
) -> bool:
    """Stop scheduling new jobs and wait up to timeout_seconds for in-flight work.

    APScheduler 3.x AsyncIOScheduler.shutdown(wait=True) does not await
    in-flight threadpool jobs (AsyncIOExecutor cancels pending futures). This
    coordinator stops new jobs from starting, signals running ticks to drain
    between items, ensures only one caller performs the underlying APScheduler
    shutdown (concurrent and sequential calls are safe), and awaits completion
    of active job threads off the event loop.

    Returns:
        True: all active jobs exited cleanly before timeout_seconds elapsed.
        False: bounded wait expired while at least one job thread was still
            running. Those threads cannot be force-killed safely; any unfinished
            executions remain recoverable via the existing 180s stale-lock
            lease timeout on the next runner tick after restart.
    """

    global _scheduler_shutdown_claimed

    if isinstance(timeout_seconds, bool) or not isinstance(timeout_seconds, (int, float)):
        raise TypeError("timeout_seconds must be a finite non-negative number.")
    if not math.isfinite(timeout_seconds) or timeout_seconds < 0:
        raise ValueError("timeout_seconds must be a finite non-negative number.")

    with _state_lock:
        _shutdown_event.set()
        should_shutdown_scheduler = not _scheduler_shutdown_claimed
        if should_shutdown_scheduler:
            _scheduler_shutdown_claimed = True

    if should_shutdown_scheduler and scheduler.running:
        try:
            scheduler.shutdown(wait=False)
        except SchedulerNotRunningError:
            pass
        except Exception:
            with _state_lock:
                _scheduler_shutdown_claimed = False
            raise

    completed = await asyncio.to_thread(_idle_event.wait, float(timeout_seconds))
    if not completed:
        with _state_lock:
            remaining = _inflight_count
        logger.warning(
            "Scheduler shutdown timed out waiting for %s in-flight job(s); "
            "unfinished executions will recover via lease expiration.",
            remaining,
        )

    return completed
