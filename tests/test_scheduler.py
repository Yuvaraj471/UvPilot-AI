from unittest.mock import Mock

import app.core.scheduler as scheduler_module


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
    db.close.assert_called_once_with()
