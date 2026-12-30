import asyncio
import threading
from unittest.mock import Mock

import pytest
from apscheduler.schedulers import SchedulerNotRunningError
from apscheduler.schedulers.asyncio import AsyncIOScheduler

import app.core.scheduler as scheduler_module
import app.main as main_module
from app.services.automation_runner_service import RunnerTickSummary


@pytest.fixture(autouse=True)
def _reset_scheduler_shutdown_state():
    """Ensure direct scheduler job tests start with an active (non-shutdown) state."""

    scheduler_module.reset_shutdown_state()
    yield
    scheduler_module.reset_shutdown_state()


def test_dispatch_scheduled_workflows_job(monkeypatch):
    db = Mock()
    executions = [Mock(), Mock()]
    session_factory = Mock(return_value=db)
    dispatch = Mock(return_value=executions)

    monkeypatch.setattr(scheduler_module, "SessionLocal", session_factory)
    monkeypatch.setattr(
        scheduler_module,
        "dispatch_due_scheduled_workflows",
        dispatch,
    )

    scheduler_module.dispatch_scheduled_workflows_job()

    session_factory.assert_called_once_with()
    dispatch.assert_called_once_with(db)
    db.close.assert_called_once_with()


def test_dispatch_scheduled_workflows_job_closes_session_on_error(
    monkeypatch,
    caplog,
):
    secret_detail = "db_password=supersecret host=internal-db"
    db = Mock()
    session_factory = Mock(return_value=db)
    dispatch = Mock(side_effect=RuntimeError(secret_detail))

    monkeypatch.setattr(scheduler_module, "SessionLocal", session_factory)
    monkeypatch.setattr(
        scheduler_module,
        "dispatch_due_scheduled_workflows",
        dispatch,
    )

    with caplog.at_level("ERROR", logger=scheduler_module.__name__):
        scheduler_module.dispatch_scheduled_workflows_job()

    dispatch.assert_called_once_with(db)
    db.rollback.assert_called_once_with()
    db.close.assert_called_once_with()
    assert "error_type=RuntimeError" in caplog.text
    assert secret_detail not in caplog.text
    assert "supersecret" not in caplog.text
    assert "internal-db" not in caplog.text
    assert all(record.exc_info is None for record in caplog.records)


def test_dispatch_scheduled_workflows_job_isolates_error_across_runs(
    monkeypatch,
):
    db_first = Mock()
    db_second = Mock()
    session_factory = Mock(side_effect=[db_first, db_second])
    dispatch = Mock(side_effect=[RuntimeError("Temporary failure"), [Mock()]])

    monkeypatch.setattr(scheduler_module, "SessionLocal", session_factory)
    monkeypatch.setattr(
        scheduler_module,
        "dispatch_due_scheduled_workflows",
        dispatch,
    )

    scheduler_module.dispatch_scheduled_workflows_job()
    scheduler_module.dispatch_scheduled_workflows_job()

    assert dispatch.call_count == 2
    db_first.rollback.assert_called_once_with()
    db_first.close.assert_called_once_with()
    db_second.rollback.assert_not_called()
    db_second.close.assert_called_once_with()


def test_run_pending_executions_job_invokes_runner_with_session_factory(
    monkeypatch,
    caplog,
):
    session_factory = Mock()
    summary = RunnerTickSummary(
        worker_id="runner-test",
        recovered_count=1,
        claimed_count=2,
        completed_count=2,
    )
    runner = Mock(return_value=summary)

    monkeypatch.setattr(scheduler_module, "SessionLocal", session_factory)
    monkeypatch.setattr(scheduler_module, "run_pending_executions", runner)

    with caplog.at_level("INFO", logger=scheduler_module.__name__):
        scheduler_module.run_pending_executions_job()

    runner.assert_called_once_with(
        session_factory=session_factory,
        should_stop=scheduler_module._shutdown_event.is_set,
        on_progress=scheduler_module.runner_heartbeat.record_tick_progress,
    )
    assert "claimed=2" in caplog.text
    assert "completed=2" in caplog.text


def test_run_pending_executions_job_handles_error_without_leaking_details(
    monkeypatch,
    caplog,
):
    secret_detail = "smtp_password=supersecret host=internal-db"
    session_factory = Mock()
    runner = Mock(side_effect=[RuntimeError(secret_detail), RunnerTickSummary(worker_id="w2")])

    monkeypatch.setattr(scheduler_module, "SessionLocal", session_factory)
    monkeypatch.setattr(scheduler_module, "run_pending_executions", runner)

    with caplog.at_level("ERROR", logger=scheduler_module.__name__):
        scheduler_module.run_pending_executions_job()
        scheduler_module.run_pending_executions_job()

    assert runner.call_count == 2
    assert "RuntimeError" in caplog.text
    assert secret_detail not in caplog.text
    assert "supersecret" not in caplog.text
    assert "internal-db" not in caplog.text
    snap = scheduler_module.runner_heartbeat.snapshot()
    assert snap.last_failed_tick_at is not None
    assert snap.last_successful_tick_at is not None
    assert snap.consecutive_failures == 0
    assert snap.tick_in_progress is False


def test_configure_scheduler_registers_both_jobs_without_duplicates(monkeypatch):
    isolated_scheduler = AsyncIOScheduler(timezone="UTC")
    monkeypatch.setattr(scheduler_module, "scheduler", isolated_scheduler)

    # Call twice to verify replace_existing prevents duplicate jobs.
    scheduler_module.configure_scheduler()
    scheduler_module.configure_scheduler()

    assert isolated_scheduler.running is False

    jobs = {job.id: job for job in isolated_scheduler.get_jobs()}
    assert set(jobs) == {
        "scheduled_automation_dispatch",
        "automation_execution_runner",
    }

    dispatch_job = jobs["scheduled_automation_dispatch"]
    assert dispatch_job.func is scheduler_module.dispatch_scheduled_workflows_job
    assert dispatch_job.trigger.interval.total_seconds() == 60.0
    assert dispatch_job.max_instances == 1
    assert dispatch_job.coalesce is True

    runner_job = jobs["automation_execution_runner"]
    assert runner_job.func is scheduler_module.run_pending_executions_job
    assert runner_job.trigger.interval.total_seconds() == 15.0
    assert runner_job.max_instances == 1
    assert runner_job.coalesce is True


def test_shutdown_scheduler_blocks_new_jobs_and_waits_for_inflight_runner(monkeypatch):
    scheduler_module.reset_shutdown_state()
    isolated_scheduler = AsyncIOScheduler(timezone="UTC")
    monkeypatch.setattr(scheduler_module, "scheduler", isolated_scheduler)

    started = threading.Event()
    allow_finish = threading.Event()
    finished = threading.Event()
    runner_calls = 0

    def blocking_runner(*, session_factory, should_stop=None, on_progress=None):
        nonlocal runner_calls
        runner_calls += 1
        started.set()
        allow_finish.wait(timeout=5)
        finished.set()
        return RunnerTickSummary(worker_id="w-inflight", claimed_count=1, completed_count=1)

    dispatch_mock = Mock(return_value=[])
    monkeypatch.setattr(scheduler_module, "run_pending_executions", blocking_runner)
    monkeypatch.setattr(scheduler_module, "dispatch_due_scheduled_workflows", dispatch_mock)

    async def scenario():
        worker = threading.Thread(target=scheduler_module.run_pending_executions_job)
        worker.start()
        try:
            assert started.wait(timeout=5)

            shutdown_task = asyncio.create_task(
                scheduler_module.shutdown_scheduler(timeout_seconds=5.0)
            )
            # Yield once so shutdown_scheduler sets _shutdown_event and begins waiting.
            await asyncio.sleep(0)

            # New jobs triggered after shutdown begins must exit immediately without running.
            scheduler_module.run_pending_executions_job()
            scheduler_module.dispatch_scheduled_workflows_job()
            assert runner_calls == 1
            dispatch_mock.assert_not_called()
            assert not shutdown_task.done()

            # Allow in-flight runner persistence to complete; shutdown now succeeds cleanly.
            allow_finish.set()
            assert await shutdown_task is True
            assert finished.is_set()

            # Repeated shutdown is safe and idempotent.
            assert await scheduler_module.shutdown_scheduler(timeout_seconds=1.0) is True
        finally:
            allow_finish.set()
            worker.join(timeout=5)
            scheduler_module.reset_shutdown_state()

    asyncio.run(scenario())


def test_shutdown_scheduler_times_out_when_inflight_exceeds_deadline(monkeypatch):
    scheduler_module.reset_shutdown_state()
    isolated_scheduler = AsyncIOScheduler(timezone="UTC")
    monkeypatch.setattr(scheduler_module, "scheduler", isolated_scheduler)

    started = threading.Event()
    allow_finish = threading.Event()

    def stuck_runner(*, session_factory, should_stop=None, on_progress=None):
        started.set()
        allow_finish.wait(timeout=5)
        return RunnerTickSummary(worker_id="w-stuck")

    monkeypatch.setattr(scheduler_module, "run_pending_executions", stuck_runner)

    async def scenario():
        worker = threading.Thread(target=scheduler_module.run_pending_executions_job)
        worker.start()
        try:
            assert started.wait(timeout=5)
            completed = await scheduler_module.shutdown_scheduler(timeout_seconds=0.05)
            assert completed is False
        finally:
            allow_finish.set()
            worker.join(timeout=5)
            scheduler_module.reset_shutdown_state()

    asyncio.run(scenario())


def test_shutdown_scheduler_validates_timeout_and_start_resets_state(monkeypatch):
    isolated_scheduler = AsyncIOScheduler(timezone="UTC")
    monkeypatch.setattr(scheduler_module, "scheduler", isolated_scheduler)

    async def scenario():
        with pytest.raises(ValueError, match="timeout_seconds"):
            await scheduler_module.shutdown_scheduler(timeout_seconds=-1)
        with pytest.raises(TypeError, match="timeout_seconds"):
            await scheduler_module.shutdown_scheduler(timeout_seconds=True)  # type: ignore[arg-type]

        scheduler_module.reset_shutdown_state()
        scheduler_module.start_scheduler()
        assert isolated_scheduler.running is True
        assert {job.id for job in isolated_scheduler.get_jobs()} == {
            "scheduled_automation_dispatch",
            "automation_execution_runner",
        }
        assert await scheduler_module.shutdown_scheduler(timeout_seconds=1.0) is True
        assert isolated_scheduler.running is False
        scheduler_module.reset_shutdown_state()

    asyncio.run(scenario())


def test_shutdown_scheduler_concurrent_calls_invoke_apscheduler_once(monkeypatch):
    isolated_scheduler = AsyncIOScheduler(timezone="UTC")
    monkeypatch.setattr(scheduler_module, "scheduler", isolated_scheduler)

    shutdown_calls = 0
    original_shutdown = isolated_scheduler.shutdown

    def spying_shutdown(wait=False):
        nonlocal shutdown_calls
        shutdown_calls += 1
        return original_shutdown(wait=wait)

    monkeypatch.setattr(isolated_scheduler, "shutdown", spying_shutdown)

    started = threading.Event()
    allow_finish = threading.Event()
    finished = threading.Event()

    def blocking_runner(*, session_factory, should_stop=None, on_progress=None):
        started.set()
        allow_finish.wait(timeout=5)
        finished.set()
        return RunnerTickSummary(worker_id="w-concurrent")

    monkeypatch.setattr(scheduler_module, "run_pending_executions", blocking_runner)

    async def scenario():
        isolated_scheduler.start()
        worker = threading.Thread(target=scheduler_module.run_pending_executions_job)
        worker.start()
        try:
            assert started.wait(timeout=5)

            task_a = asyncio.create_task(scheduler_module.shutdown_scheduler(timeout_seconds=5.0))
            task_b = asyncio.create_task(scheduler_module.shutdown_scheduler(timeout_seconds=5.0))
            await asyncio.sleep(0)

            assert not task_a.done()
            assert not task_b.done()

            allow_finish.set()
            results = await asyncio.gather(task_a, task_b)
            assert results == [True, True]
            assert finished.is_set()
            assert shutdown_calls == 1
            assert isolated_scheduler.running is False
        finally:
            allow_finish.set()
            worker.join(timeout=5)
            if isolated_scheduler.running:
                original_shutdown(wait=False)
            scheduler_module.reset_shutdown_state()

    asyncio.run(scenario())


def test_shutdown_scheduler_handles_external_stop_race(monkeypatch):
    isolated_scheduler = AsyncIOScheduler(timezone="UTC")
    monkeypatch.setattr(scheduler_module, "scheduler", isolated_scheduler)

    def race_shutdown(wait=False):
        raise SchedulerNotRunningError()

    monkeypatch.setattr(isolated_scheduler, "start", lambda: None)
    isolated_scheduler.state = 1  # STATE_RUNNING so scheduler.running is True
    monkeypatch.setattr(isolated_scheduler, "shutdown", race_shutdown)

    async def scenario():
        result = await scheduler_module.shutdown_scheduler(timeout_seconds=1.0)
        assert result is True
        isolated_scheduler.state = 0

    asyncio.run(scenario())


def test_app_lifespan_starts_and_awaits_scheduler_shutdown(monkeypatch):
    isolated_scheduler = AsyncIOScheduler(timezone="UTC")
    monkeypatch.setattr(scheduler_module, "scheduler", isolated_scheduler)

    started = threading.Event()
    allow_finish = threading.Event()
    finished = threading.Event()

    def blocking_runner(*, session_factory, should_stop=None, on_progress=None):
        started.set()
        allow_finish.wait(timeout=5)
        finished.set()
        return RunnerTickSummary(worker_id="w-lifespan")

    monkeypatch.setattr(scheduler_module, "run_pending_executions", blocking_runner)
    monkeypatch.setattr(scheduler_module, "dispatch_due_scheduled_workflows", Mock(return_value=[]))

    async def scenario():
        lifespan_cm = main_module.lifespan(main_module.app)
        await lifespan_cm.__aenter__()
        worker = threading.Thread(target=scheduler_module.run_pending_executions_job)
        exit_task = None
        try:
            assert isolated_scheduler.running is True
            assert {job.id for job in isolated_scheduler.get_jobs()} == {
                "scheduled_automation_dispatch",
                "automation_execution_runner",
            }

            worker.start()
            assert started.wait(timeout=5)

            exit_task = asyncio.create_task(lifespan_cm.__aexit__(None, None, None))
            await asyncio.sleep(0)

            # Lifespan must remain waiting while the in-flight runner is still active.
            assert not exit_task.done()
            assert scheduler_module._shutdown_event.is_set()

            allow_finish.set()
            await exit_task
            assert finished.is_set()
            assert isolated_scheduler.running is False
        finally:
            allow_finish.set()
            if worker.is_alive():
                worker.join(timeout=5)
            if exit_task is not None and not exit_task.done():
                await exit_task
            if isolated_scheduler.running:
                isolated_scheduler.shutdown(wait=False)
            scheduler_module.reset_shutdown_state()

    asyncio.run(scenario())
