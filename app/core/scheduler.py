import asyncio
import logging
import math
import threading
from collections.abc import Callable
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Literal

from apscheduler.schedulers import SchedulerNotRunningError
from apscheduler.schedulers.asyncio import AsyncIOScheduler

from app.core.database import SessionLocal
from app.services.automation_runner_service import run_pending_executions
from app.services.scheduled_trigger_service import (
    dispatch_due_scheduled_workflows,
)

logger = logging.getLogger(__name__)

DEFAULT_SHUTDOWN_TIMEOUT_SECONDS = 30.0
DEFAULT_RUNNER_STARTUP_GRACE_SECONDS = 30.0
DEFAULT_RUNNER_STALE_SECONDS = 90.0
DEFAULT_RUNNER_DEGRADED_FAILURE_THRESHOLD = 3

AutomationRunnerState = Literal["starting", "healthy", "degraded", "stale", "stopped"]


@dataclass(frozen=True, slots=True)
class RunnerHeartbeatSnapshot:
    """Thread-safe read-only snapshot of in-process automation runner health."""

    lifecycle_state: Literal["starting", "running", "stopped"]
    started_at: datetime | None
    last_tick_started_at: datetime | None
    last_tick_progress_at: datetime | None
    last_tick_completed_at: datetime | None
    last_successful_tick_at: datetime | None
    last_failed_tick_at: datetime | None
    consecutive_failures: int
    tick_in_progress: bool
    last_worker_id: str | None


class RunnerHeartbeat:
    """Thread-safe in-process heartbeat tracker for the single-replica runner."""

    def __init__(self, *, clock: Callable[[], datetime] | None = None) -> None:
        self._lock = threading.Lock()
        self._clock = clock or (lambda: datetime.now(UTC))
        self._lifecycle_state: Literal["starting", "running", "stopped"] = "stopped"
        self._started_at: datetime | None = None
        self._last_tick_started_at: datetime | None = None
        self._last_tick_progress_at: datetime | None = None
        self._last_tick_completed_at: datetime | None = None
        self._last_successful_tick_at: datetime | None = None
        self._last_failed_tick_at: datetime | None = None
        self._consecutive_failures: int = 0
        self._tick_in_progress: bool = False
        self._last_worker_id: str | None = None

    def _now(self, override: datetime | None = None) -> datetime:
        ts = override if override is not None else self._clock()
        if ts.tzinfo is None:
            raise ValueError("Heartbeat timestamps must be timezone-aware.")
        return ts.astimezone(UTC)

    def reset(self) -> None:
        with self._lock:
            self._lifecycle_state = "stopped"
            self._started_at = None
            self._last_tick_started_at = None
            self._last_tick_progress_at = None
            self._last_tick_completed_at = None
            self._last_successful_tick_at = None
            self._last_failed_tick_at = None
            self._consecutive_failures = 0
            self._tick_in_progress = False
            self._last_worker_id = None

    def mark_started(self, *, now: datetime | None = None) -> None:
        ts = self._now(now)
        with self._lock:
            self._lifecycle_state = "starting"
            self._started_at = ts
            self._last_tick_started_at = None
            self._last_tick_progress_at = None
            self._last_tick_completed_at = None
            self._last_successful_tick_at = None
            self._last_failed_tick_at = None
            self._consecutive_failures = 0
            self._tick_in_progress = False
            self._last_worker_id = None

    def mark_stopped(self) -> None:
        with self._lock:
            self._lifecycle_state = "stopped"
            self._tick_in_progress = False

    def record_tick_started(self, *, now: datetime | None = None) -> None:
        ts = self._now(now)
        with self._lock:
            if self._lifecycle_state == "stopped":
                self._lifecycle_state = "starting"
                if self._started_at is None:
                    self._started_at = ts
            self._tick_in_progress = True
            self._last_tick_started_at = ts
            self._last_tick_progress_at = ts

    def record_tick_progress(self, *, now: datetime | None = None) -> None:
        ts = self._now(now)
        with self._lock:
            if self._tick_in_progress:
                self._last_tick_progress_at = ts

    def record_tick_succeeded(
        self,
        *,
        worker_id: str | None = None,
        now: datetime | None = None,
    ) -> None:
        ts = self._now(now)
        with self._lock:
            self._lifecycle_state = "running"
            self._tick_in_progress = False
            self._last_tick_completed_at = ts
            self._last_successful_tick_at = ts
            self._last_tick_progress_at = ts
            self._consecutive_failures = 0
            self._last_worker_id = worker_id

    def record_tick_failed(self, *, now: datetime | None = None) -> None:
        ts = self._now(now)
        with self._lock:
            self._tick_in_progress = False
            self._last_tick_completed_at = ts
            self._last_failed_tick_at = ts
            self._consecutive_failures += 1

    def snapshot(self) -> RunnerHeartbeatSnapshot:
        with self._lock:
            return RunnerHeartbeatSnapshot(
                lifecycle_state=self._lifecycle_state,
                started_at=self._started_at,
                last_tick_started_at=self._last_tick_started_at,
                last_tick_progress_at=self._last_tick_progress_at,
                last_tick_completed_at=self._last_tick_completed_at,
                last_successful_tick_at=self._last_successful_tick_at,
                last_failed_tick_at=self._last_failed_tick_at,
                consecutive_failures=self._consecutive_failures,
                tick_in_progress=self._tick_in_progress,
                last_worker_id=self._last_worker_id,
            )

    def evaluate_readiness(
        self,
        *,
        scheduler_running: bool,
        now: datetime | None = None,
        startup_grace_seconds: float = DEFAULT_RUNNER_STARTUP_GRACE_SECONDS,
        stale_seconds: float = DEFAULT_RUNNER_STALE_SECONDS,
        failure_threshold: int = DEFAULT_RUNNER_DEGRADED_FAILURE_THRESHOLD,
    ) -> AutomationRunnerState:
        current = self._now(now)
        with self._lock:
            if not scheduler_running or self._lifecycle_state == "stopped":
                return "stopped"
            if self._consecutive_failures >= failure_threshold:
                return "degraded"
            if self._last_successful_tick_at is None:
                if (
                    self._started_at is not None
                    and (current - self._started_at).total_seconds() <= startup_grace_seconds
                ):
                    return "starting"
                if (
                    self._tick_in_progress
                    and self._last_tick_progress_at is not None
                    and (current - self._last_tick_progress_at).total_seconds() <= stale_seconds
                ):
                    return "starting"
                return "stale"

            last_activity = self._last_successful_tick_at
            if (
                self._tick_in_progress
                and self._last_tick_progress_at is not None
                and self._last_tick_progress_at > last_activity
            ):
                last_activity = self._last_tick_progress_at

            if (current - last_activity).total_seconds() > stale_seconds:
                return "stale"

            return "healthy"


runner_heartbeat = RunnerHeartbeat()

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
        except Exception as exc:
            db.rollback()
            logger.error(
                "Scheduled automation dispatch failed (error_type=%s).",
                type(exc).__name__,
                extra={"error_type": type(exc).__name__},
            )
        finally:
            db.close()


def run_pending_executions_job():
    """Process one automation execution runner cycle using short-lived sessions."""

    with _track_inflight_job() as acquired:
        if not acquired:
            return

        runner_heartbeat.record_tick_started()
        tick_succeeded = False
        tick_worker_id: str | None = None

        try:
            summary = run_pending_executions(
                session_factory=SessionLocal,
                should_stop=_shutdown_event.is_set,
                on_progress=runner_heartbeat.record_tick_progress,
            )
            tick_succeeded = True
            tick_worker_id = summary.worker_id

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
                    extra={
                        "worker_id": summary.worker_id,
                        "recovered_count": summary.recovered_count,
                        "claimed_count": summary.claimed_count,
                        "completed_count": summary.completed_count,
                        "retried_count": summary.retried_count,
                        "failed_count": summary.failed_count,
                        "cancelled_count": summary.cancelled_count,
                        "ownership_lost_count": summary.ownership_lost_count,
                        "released_count": summary.released_count,
                    },
                )
        except Exception as exc:
            logger.error(
                "Automation execution runner tick failed (error_type=%s).",
                type(exc).__name__,
                extra={"error_type": type(exc).__name__},
            )
        finally:
            if tick_succeeded:
                runner_heartbeat.record_tick_succeeded(worker_id=tick_worker_id)
            else:
                runner_heartbeat.record_tick_failed()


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
    runner_heartbeat.mark_started()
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
    runner_heartbeat.mark_stopped()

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
