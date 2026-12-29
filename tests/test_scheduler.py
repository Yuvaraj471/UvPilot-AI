from unittest.mock import Mock

from apscheduler.schedulers.asyncio import AsyncIOScheduler

import app.core.scheduler as scheduler_module
from app.services.automation_runner_service import RunnerTickSummary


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
):
    db = Mock()
    session_factory = Mock(return_value=db)
    dispatch = Mock(side_effect=RuntimeError("Dispatch failed"))

    monkeypatch.setattr(scheduler_module, "SessionLocal", session_factory)
    monkeypatch.setattr(
        scheduler_module,
        "dispatch_due_scheduled_workflows",
        dispatch,
    )

    scheduler_module.dispatch_scheduled_workflows_job()

    dispatch.assert_called_once_with(db)
    db.rollback.assert_called_once_with()
    db.close.assert_called_once_with()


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

    runner.assert_called_once_with(session_factory=session_factory)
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
