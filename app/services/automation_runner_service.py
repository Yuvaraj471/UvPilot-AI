import hashlib
import logging
import os
import socket
from collections.abc import Callable
from copy import deepcopy
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Literal
from uuid import UUID, uuid4

from sqlalchemy import func, or_, select, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.models.automation_execution import AutomationExecution
from app.models.automation_execution_log import AutomationExecutionLog
from app.models.automation_workflow import AutomationWorkflow
from app.models.organization import Organization
from app.schemas.automation_action import validate_action_configuration
from app.services.automation_executors import (
    ActionExecutorRegistry,
    AutomationExecutionError,
    ExecutionContext,
    ExecutionResult,
    PermanentExecutionError,
    RetryableExecutionError,
    build_default_executor_registry,
)
from app.services.automation_policy_service import get_automation_action_policy

logger = logging.getLogger(__name__)

MAX_WORKER_ID_LENGTH = 120
MAX_ERROR_MESSAGE_LENGTH = 2000
MAX_BACKOFF_EXPONENT = 64

DEFAULT_BATCH_SIZE = 5
DEFAULT_RECOVERY_BATCH_SIZE = 20
DEFAULT_LEASE_TIMEOUT_SECONDS = 180
DEFAULT_RETRY_BASE_SECONDS = 30
DEFAULT_RETRY_MAX_SECONDS = 900

PersistenceOutcome = Literal["completed", "retried", "failed", "ownership_lost"]


@dataclass(frozen=True, slots=True)
class ClaimedExecution:
    """Immutable execution snapshot detached from any database session."""

    id: UUID
    organization_id: UUID
    workflow_id: UUID
    requested_by: UUID | None
    attempt_number: int
    max_attempts: int
    action_snapshot: dict[str, Any]
    risk_level: str
    requires_approval: bool
    approved_by: UUID | None
    approved_at: datetime | None


@dataclass(frozen=True, slots=True)
class ClaimResult:
    """Result of one claim pass including pre-flight terminations."""

    claimed: tuple[ClaimedExecution, ...]
    cancelled_count: int = 0
    failed_preflight_count: int = 0


@dataclass(frozen=True, slots=True)
class RunnerTickSummary:
    """Aggregate outcome of one background runner tick."""

    worker_id: str
    recovered_count: int = 0
    claimed_count: int = 0
    completed_count: int = 0
    retried_count: int = 0
    failed_count: int = 0
    cancelled_count: int = 0
    ownership_lost_count: int = 0
    released_count: int = 0


def _validate_positive_int(value: object, field_name: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise TypeError(f"{field_name} must be an integer.")
    if value < 1:
        raise ValueError(f"{field_name} must be at least 1.")
    return value


def _validate_timezone_aware(value: object, field_name: str) -> datetime:
    if not isinstance(value, datetime) or value.tzinfo is None:
        raise ValueError(f"{field_name} must be a timezone-aware datetime.")
    return value.astimezone(UTC)


def _validate_worker_id(worker_id: object) -> str:
    if not isinstance(worker_id, str):
        raise TypeError("worker_id must be a string.")
    normalized = worker_id.strip()
    if not normalized or len(normalized) > MAX_WORKER_ID_LENGTH:
        raise ValueError(f"worker_id must be between 1 and {MAX_WORKER_ID_LENGTH} characters.")
    return normalized


def _is_postgresql(db: Session) -> bool:
    try:
        bind = db.get_bind()
    except Exception:
        return False
    return bind is not None and bind.dialect.name == "postgresql"


def _truncate_message(message: str) -> str:
    return message.strip()[:MAX_ERROR_MESSAGE_LENGTH]


def generate_worker_id() -> str:
    """Generate a unique worker identifier capped at 120 characters.

    Uses a short SHA-256 digest of the hostname so host identity is hashed
    rather than exposed verbatim in lock or log metadata.
    """

    host_digest = hashlib.sha256(socket.gethostname().encode("utf-8")).hexdigest()[:8]
    worker_id = f"runner-{host_digest}-{os.getpid()}-{uuid4().hex}"
    return worker_id[:MAX_WORKER_ID_LENGTH]


def calculate_retry_delay_seconds(
    attempt_count: int,
    base_seconds: int = DEFAULT_RETRY_BASE_SECONDS,
    max_seconds: int = DEFAULT_RETRY_MAX_SECONDS,
) -> int:
    """Calculate capped exponential backoff delay in seconds."""

    validated_attempt = _validate_positive_int(attempt_count, "attempt_count")
    validated_base = _validate_positive_int(base_seconds, "base_seconds")
    validated_max = _validate_positive_int(max_seconds, "max_seconds")

    if validated_max < validated_base:
        raise ValueError("max_seconds must be greater than or equal to base_seconds.")

    exponent = validated_attempt - 1
    if exponent >= MAX_BACKOFF_EXPONENT:
        return validated_max

    return min(validated_base * (2**exponent), validated_max)


def recover_stale_executions(
    db: Session,
    *,
    now: datetime | None = None,
    batch_size: int = DEFAULT_RECOVERY_BATCH_SIZE,
    lease_timeout_seconds: int = DEFAULT_LEASE_TIMEOUT_SECONDS,
    retry_base_seconds: int = DEFAULT_RETRY_BASE_SECONDS,
    retry_max_seconds: int = DEFAULT_RETRY_MAX_SECONDS,
) -> int:
    """Requeue or fail a bounded batch of executions stuck beyond lease timeout."""

    current_time = _validate_timezone_aware(now or datetime.now(UTC), "now")
    validated_batch_size = _validate_positive_int(batch_size, "batch_size")
    validated_lease = _validate_positive_int(lease_timeout_seconds, "lease_timeout_seconds")
    validated_base = _validate_positive_int(retry_base_seconds, "retry_base_seconds")
    validated_max = _validate_positive_int(retry_max_seconds, "retry_max_seconds")
    if validated_max < validated_base:
        raise ValueError("retry_max_seconds must be greater than or equal to retry_base_seconds.")

    stale_cutoff = current_time - timedelta(seconds=validated_lease)
    is_pg = _is_postgresql(db)

    candidate_ids = list(
        db.scalars(
            select(AutomationExecution.id)
            .where(
                AutomationExecution.status == "running",
                AutomationExecution.locked_at.is_not(None),
                AutomationExecution.locked_at < stale_cutoff,
            )
            .order_by(
                AutomationExecution.locked_at.asc(),
                AutomationExecution.id.asc(),
            )
            .limit(validated_batch_size)
        ).all()
    )

    recovered_count = 0

    for execution_id in candidate_ids:
        committing = False
        try:
            select_stmt = select(
                AutomationExecution.id,
                AutomationExecution.organization_id,
                AutomationExecution.attempt_count,
                AutomationExecution.max_attempts,
                AutomationExecution.locked_by,
                AutomationExecution.locked_at,
            ).where(
                AutomationExecution.id == execution_id,
                AutomationExecution.status == "running",
                AutomationExecution.locked_at.is_not(None),
                AutomationExecution.locked_at < stale_cutoff,
            )
            if is_pg:
                select_stmt = select_stmt.with_for_update(skip_locked=True)

            row = db.execute(select_stmt).first()
            if row is None:
                db.rollback()
                continue

            _, organization_id, attempt_count, max_attempts, old_locked_by, old_locked_at = row

            lock_owner_filter = (
                AutomationExecution.locked_by.is_(None)
                if old_locked_by is None
                else AutomationExecution.locked_by == old_locked_by
            )

            update_where = (
                AutomationExecution.id == execution_id,
                AutomationExecution.status == "running",
                AutomationExecution.locked_at == old_locked_at,
                lock_owner_filter,
            )

            if attempt_count < max_attempts:
                retry_delay = calculate_retry_delay_seconds(
                    max(attempt_count, 1),
                    base_seconds=validated_base,
                    max_seconds=validated_max,
                )
                next_retry_at = current_time + timedelta(seconds=retry_delay)
                message = "Execution lease expired and was requeued for retry."

                result = db.execute(
                    update(AutomationExecution)
                    .where(*update_where)
                    .values(
                        status="pending",
                        next_retry_at=next_retry_at,
                        locked_at=None,
                        locked_by=None,
                        error_message=message,
                        updated_at=current_time,
                    ),
                    execution_options={"synchronize_session": False},
                )
                if result.rowcount != 1:
                    db.rollback()
                    continue

                db.add(
                    AutomationExecutionLog(
                        organization_id=organization_id,
                        execution_id=execution_id,
                        step_name="recovery",
                        log_level="warning",
                        message=message,
                        details={
                            "attempt_number": attempt_count,
                            "max_attempts": max_attempts,
                            "retry_delay_seconds": retry_delay,
                            "next_retry_at": next_retry_at.isoformat(),
                            "reason": "lease_expired",
                        },
                    )
                )
            else:
                message = "Execution lease expired after maximum attempts."

                result = db.execute(
                    update(AutomationExecution)
                    .where(*update_where)
                    .values(
                        status="failed",
                        completed_at=current_time,
                        next_retry_at=None,
                        locked_at=None,
                        locked_by=None,
                        error_message=message,
                        updated_at=current_time,
                    ),
                    execution_options={"synchronize_session": False},
                )
                if result.rowcount != 1:
                    db.rollback()
                    continue

                db.add(
                    AutomationExecutionLog(
                        organization_id=organization_id,
                        execution_id=execution_id,
                        step_name="recovery",
                        log_level="error",
                        message=message,
                        details={
                            "attempt_number": attempt_count,
                            "max_attempts": max_attempts,
                            "reason": "lease_expired_exhausted",
                        },
                    )
                )

            committing = True
            db.commit()
            db.expire_all()
            recovered_count += 1
        except SQLAlchemyError:
            db.rollback()
            raise
        except Exception as exc:
            db.rollback()
            if committing:
                raise
            logger.warning(
                "Skipping stale automation execution %s during recovery (error_type=%s).",
                execution_id,
                type(exc).__name__,
            )
            continue

    return recovered_count


def _terminate_before_claim(
    db: Session,
    *,
    execution_id: UUID,
    organization_id: UUID,
    current_time: datetime,
    status: Literal["cancelled", "failed"],
    log_level: Literal["warning", "error"],
    message: str,
    reason_code: str,
) -> bool:
    """Atomically cancel or fail a pending execution during pre-flight checks."""

    safe_message = _truncate_message(message)
    result = db.execute(
        update(AutomationExecution)
        .where(
            AutomationExecution.id == execution_id,
            AutomationExecution.status == "pending",
            AutomationExecution.locked_at.is_(None),
            or_(
                AutomationExecution.next_retry_at.is_(None),
                AutomationExecution.next_retry_at <= current_time,
            ),
        )
        .values(
            status=status,
            completed_at=current_time,
            next_retry_at=None,
            locked_at=None,
            locked_by=None,
            error_message=safe_message,
            updated_at=current_time,
        ),
        execution_options={"synchronize_session": False},
    )
    if result.rowcount != 1:
        db.rollback()
        return False

    db.add(
        AutomationExecutionLog(
            organization_id=organization_id,
            execution_id=execution_id,
            step_name="preflight",
            log_level=log_level,
            message=safe_message,
            details={"reason": reason_code, "status": status},
        )
    )
    db.commit()
    db.expire_all()
    return True


def claim_pending_executions_with_stats(
    db: Session,
    *,
    worker_id: str,
    now: datetime | None = None,
    batch_size: int = DEFAULT_BATCH_SIZE,
) -> ClaimResult:
    """Validate and atomically claim up to batch_size eligible pending executions."""

    validated_worker_id = _validate_worker_id(worker_id)
    current_time = _validate_timezone_aware(now or datetime.now(UTC), "now")
    validated_batch_size = _validate_positive_int(batch_size, "batch_size")
    is_pg = _is_postgresql(db)

    candidate_ids = list(
        db.scalars(
            select(AutomationExecution.id)
            .where(
                AutomationExecution.status == "pending",
                AutomationExecution.locked_at.is_(None),
                or_(
                    AutomationExecution.next_retry_at.is_(None),
                    AutomationExecution.next_retry_at <= current_time,
                ),
            )
            .order_by(
                func.coalesce(
                    AutomationExecution.next_retry_at,
                    AutomationExecution.created_at,
                ).asc(),
                AutomationExecution.created_at.asc(),
            )
            .limit(validated_batch_size)
        ).all()
    )

    claimed: list[ClaimedExecution] = []
    cancelled_count = 0
    failed_preflight_count = 0

    for execution_id in candidate_ids:
        committing = False
        try:
            select_stmt = select(
                AutomationExecution.id,
                AutomationExecution.organization_id,
                AutomationExecution.workflow_id,
                AutomationExecution.requested_by,
                AutomationExecution.attempt_count,
                AutomationExecution.max_attempts,
                AutomationExecution.action_snapshot,
                AutomationExecution.risk_level,
                AutomationExecution.requires_approval,
                AutomationExecution.approved_by,
                AutomationExecution.approved_at,
            ).where(
                AutomationExecution.id == execution_id,
                AutomationExecution.status == "pending",
                AutomationExecution.locked_at.is_(None),
                or_(
                    AutomationExecution.next_retry_at.is_(None),
                    AutomationExecution.next_retry_at <= current_time,
                ),
            )
            if is_pg:
                select_stmt = select_stmt.with_for_update(skip_locked=True)

            row = db.execute(select_stmt).first()
            if row is None:
                db.rollback()
                continue

            (
                exec_id,
                organization_id,
                workflow_id,
                requested_by,
                attempt_count,
                max_attempts,
                action_snapshot,
                risk_level,
                requires_approval,
                approved_by,
                approved_at,
            ) = row

            # 1. Organization existence and active check.
            organization_is_active = db.scalar(
                select(Organization.is_active).where(Organization.id == organization_id)
            )
            if organization_is_active is None:
                committing = True
                if _terminate_before_claim(
                    db,
                    execution_id=exec_id,
                    organization_id=organization_id,
                    current_time=current_time,
                    status="failed",
                    log_level="error",
                    message="Organization was not found for this execution.",
                    reason_code="organization_not_found",
                ):
                    failed_preflight_count += 1
                continue

            if not organization_is_active:
                committing = True
                if _terminate_before_claim(
                    db,
                    execution_id=exec_id,
                    organization_id=organization_id,
                    current_time=current_time,
                    status="cancelled",
                    log_level="warning",
                    message="Organization is inactive and cannot run automations.",
                    reason_code="organization_inactive",
                ):
                    cancelled_count += 1
                continue

            # 2. Workflow existence and active check (cancels approved queued runs too).
            workflow_is_active = db.scalar(
                select(AutomationWorkflow.is_active).where(
                    AutomationWorkflow.id == workflow_id,
                    AutomationWorkflow.organization_id == organization_id,
                )
            )
            if workflow_is_active is None or not workflow_is_active:
                committing = True
                if _terminate_before_claim(
                    db,
                    execution_id=exec_id,
                    organization_id=organization_id,
                    current_time=current_time,
                    status="cancelled",
                    log_level="warning",
                    message="Workflow is inactive or no longer exists.",
                    reason_code="workflow_inactive",
                ):
                    cancelled_count += 1
                continue

            # 3. Fail closed when action_snapshot is missing (never fall back to live workflow).
            if action_snapshot is None:
                committing = True
                if _terminate_before_claim(
                    db,
                    execution_id=exec_id,
                    organization_id=organization_id,
                    current_time=current_time,
                    status="failed",
                    log_level="error",
                    message="Execution is missing its action snapshot.",
                    reason_code="missing_action_snapshot",
                ):
                    failed_preflight_count += 1
                continue

            # 4. Validate snapshot strictly and re-derive server-side policy.
            try:
                validated_config = validate_action_configuration(action_snapshot)
                policy = get_automation_action_policy(validated_config)
            except ValueError:
                committing = True
                if _terminate_before_claim(
                    db,
                    execution_id=exec_id,
                    organization_id=organization_id,
                    current_time=current_time,
                    status="failed",
                    log_level="error",
                    message="Execution action snapshot is invalid.",
                    reason_code="invalid_action_snapshot",
                ):
                    failed_preflight_count += 1
                continue

            # 5. Re-verify approval metadata for high-risk / approval-required actions.
            effective_requires_approval = bool(requires_approval or policy["requires_approval"])
            if effective_requires_approval and (approved_by is None or approved_at is None):
                committing = True
                if _terminate_before_claim(
                    db,
                    execution_id=exec_id,
                    organization_id=organization_id,
                    current_time=current_time,
                    status="failed",
                    log_level="error",
                    message="Execution requires approval before it can run.",
                    reason_code="approval_required",
                ):
                    failed_preflight_count += 1
                continue

            # 6. Atomically claim execution and insert started log.
            next_attempt_number = attempt_count + 1
            result = db.execute(
                update(AutomationExecution)
                .where(
                    AutomationExecution.id == exec_id,
                    AutomationExecution.status == "pending",
                    AutomationExecution.locked_at.is_(None),
                    or_(
                        AutomationExecution.next_retry_at.is_(None),
                        AutomationExecution.next_retry_at <= current_time,
                    ),
                )
                .values(
                    status="running",
                    attempt_count=AutomationExecution.attempt_count + 1,
                    locked_at=current_time,
                    locked_by=validated_worker_id,
                    started_at=func.coalesce(AutomationExecution.started_at, current_time),
                    next_retry_at=None,
                    updated_at=current_time,
                ),
                execution_options={"synchronize_session": False},
            )
            if result.rowcount != 1:
                db.rollback()
                continue

            db.add(
                AutomationExecutionLog(
                    organization_id=organization_id,
                    execution_id=exec_id,
                    step_name="execution",
                    log_level="info",
                    message="Automation execution started.",
                    details={
                        "attempt_number": next_attempt_number,
                        "max_attempts": max_attempts,
                        "action": validated_config["action"],
                    },
                )
            )
            committing = True
            db.commit()
            db.expire_all()

            claimed.append(
                ClaimedExecution(
                    id=exec_id,
                    organization_id=organization_id,
                    workflow_id=workflow_id,
                    requested_by=requested_by,
                    attempt_number=next_attempt_number,
                    max_attempts=max_attempts,
                    action_snapshot=deepcopy(validated_config),
                    risk_level=risk_level,
                    requires_approval=effective_requires_approval,
                    approved_by=approved_by,
                    approved_at=approved_at,
                )
            )
        except SQLAlchemyError:
            db.rollback()
            raise
        except Exception as exc:
            db.rollback()
            if committing:
                raise
            logger.warning(
                "Skipping automation execution %s during claim (error_type=%s).",
                execution_id,
                type(exc).__name__,
            )
            continue

    return ClaimResult(
        claimed=tuple(claimed),
        cancelled_count=cancelled_count,
        failed_preflight_count=failed_preflight_count,
    )


def claim_pending_executions(
    db: Session,
    *,
    worker_id: str,
    now: datetime | None = None,
    batch_size: int = DEFAULT_BATCH_SIZE,
) -> list[ClaimedExecution]:
    """Claim up to batch_size eligible pending executions and return detached items."""

    return list(
        claim_pending_executions_with_stats(
            db,
            worker_id=worker_id,
            now=now,
            batch_size=batch_size,
        ).claimed
    )


def persist_execution_outcome(
    db: Session,
    *,
    claimed: ClaimedExecution,
    worker_id: str,
    outcome: ExecutionResult | AutomationExecutionError,
    now: datetime | None = None,
    retry_base_seconds: int = DEFAULT_RETRY_BASE_SECONDS,
    retry_max_seconds: int = DEFAULT_RETRY_MAX_SECONDS,
) -> PersistenceOutcome:
    """Atomically persist an executor outcome and audit log if lock ownership holds."""

    validated_worker_id = _validate_worker_id(worker_id)
    current_time = _validate_timezone_aware(now or datetime.now(UTC), "now")
    validated_base = _validate_positive_int(retry_base_seconds, "retry_base_seconds")
    validated_max = _validate_positive_int(retry_max_seconds, "retry_max_seconds")
    if validated_max < validated_base:
        raise ValueError("retry_max_seconds must be greater than or equal to retry_base_seconds.")

    action_name = str(claimed.action_snapshot.get("action", "execution"))[:150]
    ownership_where = (
        AutomationExecution.id == claimed.id,
        AutomationExecution.status == "running",
        AutomationExecution.locked_by == validated_worker_id,
    )

    try:
        if isinstance(outcome, ExecutionResult) and outcome.success is True:
            result = db.execute(
                update(AutomationExecution)
                .where(*ownership_where)
                .values(
                    status="completed",
                    output_data=deepcopy(outcome.data),
                    error_message=None,
                    completed_at=current_time,
                    next_retry_at=None,
                    locked_at=None,
                    locked_by=None,
                    updated_at=current_time,
                ),
                execution_options={"synchronize_session": False},
            )
            if result.rowcount != 1:
                db.rollback()
                return "ownership_lost"

            db.add(
                AutomationExecutionLog(
                    organization_id=claimed.organization_id,
                    execution_id=claimed.id,
                    step_name=action_name,
                    log_level="info",
                    message=outcome.message,
                    details={
                        "attempt_number": claimed.attempt_number,
                        "max_attempts": claimed.max_attempts,
                        "status": "completed",
                    },
                )
            )
            db.commit()
            db.expire_all()
            return "completed"

        if isinstance(outcome, RetryableExecutionError) and (
            claimed.attempt_number < claimed.max_attempts
        ):
            retry_delay = calculate_retry_delay_seconds(
                claimed.attempt_number,
                base_seconds=validated_base,
                max_seconds=validated_max,
            )
            next_retry_at = current_time + timedelta(seconds=retry_delay)
            safe_message = _truncate_message(outcome.message)

            result = db.execute(
                update(AutomationExecution)
                .where(*ownership_where)
                .values(
                    status="pending",
                    error_message=safe_message,
                    next_retry_at=next_retry_at,
                    locked_at=None,
                    locked_by=None,
                    updated_at=current_time,
                ),
                execution_options={"synchronize_session": False},
            )
            if result.rowcount != 1:
                db.rollback()
                return "ownership_lost"

            db.add(
                AutomationExecutionLog(
                    organization_id=claimed.organization_id,
                    execution_id=claimed.id,
                    step_name=action_name,
                    log_level="warning",
                    message=safe_message,
                    details={
                        "attempt_number": claimed.attempt_number,
                        "max_attempts": claimed.max_attempts,
                        "error_code": outcome.code,
                        "retry_delay_seconds": retry_delay,
                        "next_retry_at": next_retry_at.isoformat(),
                    },
                )
            )
            db.commit()
            db.expire_all()
            return "retried"

        if isinstance(outcome, AutomationExecutionError):
            safe_message = _truncate_message(outcome.message)
            error_code = outcome.code
        else:
            safe_message = "Unexpected automation execution failure."
            error_code = "unexpected_executor_error"

        result = db.execute(
            update(AutomationExecution)
            .where(*ownership_where)
            .values(
                status="failed",
                error_message=safe_message,
                completed_at=current_time,
                next_retry_at=None,
                locked_at=None,
                locked_by=None,
                updated_at=current_time,
            ),
            execution_options={"synchronize_session": False},
        )
        if result.rowcount != 1:
            db.rollback()
            return "ownership_lost"

        db.add(
            AutomationExecutionLog(
                organization_id=claimed.organization_id,
                execution_id=claimed.id,
                step_name=action_name,
                log_level="error",
                message=safe_message,
                details={
                    "attempt_number": claimed.attempt_number,
                    "max_attempts": claimed.max_attempts,
                    "error_code": error_code,
                    "status": "failed",
                },
            )
        )
        db.commit()
        db.expire_all()
        return "failed"
    except Exception:
        db.rollback()
        raise


def _execute_claimed_action(
    claimed: ClaimedExecution,
    registry: ActionExecutorRegistry,
) -> ExecutionResult | AutomationExecutionError:
    """Invoke a registered executor strictly from action_snapshot."""

    action_name = claimed.action_snapshot.get("action")
    if not isinstance(action_name, str) or not action_name.strip():
        return PermanentExecutionError(
            "Execution action snapshot is invalid.",
            code="invalid_action_snapshot",
        )

    context = ExecutionContext(
        execution_id=claimed.id,
        organization_id=claimed.organization_id,
        workflow_id=claimed.workflow_id,
        requested_by=claimed.requested_by,
        attempt_number=claimed.attempt_number,
    )

    try:
        executor = registry.get(action_name)
        result = executor.execute(context, deepcopy(claimed.action_snapshot))
    except AutomationExecutionError as exc:
        return exc
    except Exception:
        logger.warning(
            "Unexpected error executing automation execution %s (action=%s).",
            claimed.id,
            action_name,
        )
        return PermanentExecutionError(
            "Unexpected automation execution failure.",
            code="unexpected_executor_error",
        )

    if not isinstance(result, ExecutionResult) or result.success is not True:
        return PermanentExecutionError(
            "Executor returned an invalid execution result.",
            code="invalid_executor_result",
        )

    return result


def _release_claimed_execution(
    db: Session,
    *,
    claimed: ClaimedExecution,
    worker_id: str,
    now: datetime,
) -> bool:
    """Release an unstarted claimed execution back to pending during shutdown."""

    result = db.execute(
        update(AutomationExecution)
        .where(
            AutomationExecution.id == claimed.id,
            AutomationExecution.status == "running",
            AutomationExecution.locked_by == worker_id,
            AutomationExecution.attempt_count == claimed.attempt_number,
        )
        .values(
            status="pending",
            attempt_count=max(claimed.attempt_number - 1, 0),
            next_retry_at=None,
            locked_at=None,
            locked_by=None,
            updated_at=now,
        ),
        execution_options={"synchronize_session": False},
    )
    if result.rowcount != 1:
        db.rollback()
        return False

    db.add(
        AutomationExecutionLog(
            organization_id=claimed.organization_id,
            execution_id=claimed.id,
            step_name="shutdown",
            log_level="info",
            message="Execution released during graceful shutdown.",
            details={
                "attempt_number": claimed.attempt_number,
                "reason": "graceful_shutdown",
            },
        )
    )
    db.commit()
    db.expire_all()
    return True


def run_pending_executions(
    *,
    session_factory: Callable[[], Session],
    registry: ActionExecutorRegistry | None = None,
    worker_id: str | None = None,
    now_provider: Callable[[], datetime] | None = None,
    should_stop: Callable[[], bool] | None = None,
    on_progress: Callable[[], None] | None = None,
    batch_size: int = DEFAULT_BATCH_SIZE,
    recovery_batch_size: int = DEFAULT_RECOVERY_BATCH_SIZE,
    lease_timeout_seconds: int = DEFAULT_LEASE_TIMEOUT_SECONDS,
    retry_base_seconds: int = DEFAULT_RETRY_BASE_SECONDS,
    retry_max_seconds: int = DEFAULT_RETRY_MAX_SECONDS,
) -> RunnerTickSummary:
    """Run one recover-claim-execute-persist tick with strict session separation."""

    if not callable(session_factory):
        raise TypeError("session_factory must be callable.")
    if now_provider is not None and not callable(now_provider):
        raise TypeError("now_provider must be callable.")
    if should_stop is not None and not callable(should_stop):
        raise TypeError("should_stop must be callable.")
    if on_progress is not None and not callable(on_progress):
        raise TypeError("on_progress must be callable.")

    validated_batch_size = _validate_positive_int(batch_size, "batch_size")
    validated_recovery_batch_size = _validate_positive_int(
        recovery_batch_size, "recovery_batch_size"
    )
    validated_lease = _validate_positive_int(lease_timeout_seconds, "lease_timeout_seconds")
    validated_base = _validate_positive_int(retry_base_seconds, "retry_base_seconds")
    validated_max = _validate_positive_int(retry_max_seconds, "retry_max_seconds")
    if validated_max < validated_base:
        raise ValueError("retry_max_seconds must be greater than or equal to retry_base_seconds.")

    active_worker_id = (
        _validate_worker_id(worker_id) if worker_id is not None else generate_worker_id()
    )
    clock = now_provider or (lambda: datetime.now(UTC))
    active_registry = (
        registry
        if registry is not None
        else build_default_executor_registry(session_factory=session_factory)
    )

    if should_stop is not None and should_stop():
        return RunnerTickSummary(worker_id=active_worker_id)

    # Tx 0: recover a bounded batch of stale running executions.
    recovery_time = _validate_timezone_aware(clock(), "now")
    recovery_db = session_factory()
    try:
        recovered_count = recover_stale_executions(
            recovery_db,
            now=recovery_time,
            batch_size=validated_recovery_batch_size,
            lease_timeout_seconds=validated_lease,
            retry_base_seconds=validated_base,
            retry_max_seconds=validated_max,
        )
    finally:
        recovery_db.close()

    if should_stop is not None and should_stop():
        return RunnerTickSummary(
            worker_id=active_worker_id,
            recovered_count=recovered_count,
        )

    # Tx 1: validate and claim eligible pending executions; close session before I/O.
    claim_time = _validate_timezone_aware(clock(), "now")
    claim_db = session_factory()
    try:
        claim_result = claim_pending_executions_with_stats(
            claim_db,
            worker_id=active_worker_id,
            now=claim_time,
            batch_size=validated_batch_size,
        )
    finally:
        claim_db.close()

    completed_count = 0
    retried_count = 0
    failed_count = claim_result.failed_preflight_count
    cancelled_count = claim_result.cancelled_count
    ownership_lost_count = 0
    released_count = 0

    # Execute strictly outside runner DB transactions, then persist each atomically.
    for index, claimed in enumerate(claim_result.claimed):
        if should_stop is not None and should_stop():
            for unstarted in claim_result.claimed[index:]:
                release_time = _validate_timezone_aware(clock(), "now")
                release_db = session_factory()
                try:
                    if _release_claimed_execution(
                        release_db,
                        claimed=unstarted,
                        worker_id=active_worker_id,
                        now=release_time,
                    ):
                        released_count += 1
                except Exception as exc:
                    release_db.rollback()
                    logger.warning(
                        "Failed to release execution %s during shutdown (error_type=%s).",
                        unstarted.id,
                        type(exc).__name__,
                    )
                finally:
                    release_db.close()
            break

        outcome = _execute_claimed_action(claimed, active_registry)
        if on_progress is not None:
            on_progress()

        persist_time = _validate_timezone_aware(clock(), "now")
        persist_db = session_factory()
        try:
            status = persist_execution_outcome(
                persist_db,
                claimed=claimed,
                worker_id=active_worker_id,
                outcome=outcome,
                now=persist_time,
                retry_base_seconds=validated_base,
                retry_max_seconds=validated_max,
            )
        finally:
            persist_db.close()

        if status == "completed":
            completed_count += 1
        elif status == "retried":
            retried_count += 1
        elif status == "failed":
            failed_count += 1
        elif status == "ownership_lost":
            ownership_lost_count += 1
            logger.warning(
                "Lost lock ownership persisting automation execution %s.",
                claimed.id,
            )

    return RunnerTickSummary(
        worker_id=active_worker_id,
        recovered_count=recovered_count,
        claimed_count=len(claim_result.claimed),
        completed_count=completed_count,
        retried_count=retried_count,
        failed_count=failed_count,
        cancelled_count=cancelled_count,
        ownership_lost_count=ownership_lost_count,
        released_count=released_count,
    )
