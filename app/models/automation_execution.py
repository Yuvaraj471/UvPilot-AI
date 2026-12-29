from datetime import UTC, datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    JSON,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class AutomationExecution(Base):
    """Track an individual automation workflow execution."""

    __tablename__ = "automation_executions"

    __table_args__ = (
        CheckConstraint(
            (
                "status IN ('pending', 'running', 'completed', "
                "'failed', 'cancelled', 'awaiting_approval')"
            ),
            name="ck_automation_execution_status",
        ),
        CheckConstraint(
            "risk_level IN ('low', 'medium', 'high', 'critical')",
            name="ck_automation_execution_risk_level",
        ),
        CheckConstraint(
            "attempt_count >= 0",
            name="ck_automation_execution_attempt_count",
        ),
        CheckConstraint(
            "max_attempts >= 1",
            name="ck_automation_execution_max_attempts",
        ),
        UniqueConstraint(
            "organization_id",
            "workflow_id",
            "trigger_event_id",
            name="uq_automation_execution_event",
        ),
        Index(
            "ix_automation_executions_poll",
            "status",
            "next_retry_at",
            "created_at",
        ),
        Index(
            "ix_automation_executions_status_locked_at",
            "status",
            "locked_at",
        ),
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
    )

    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    workflow_id: Mapped[UUID] = mapped_column(
        ForeignKey("automation_workflows.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    status: Mapped[str] = mapped_column(
        String(30),
        default="pending",
        nullable=False,
        index=True,
    )

    trigger_event_id: Mapped[str | None] = mapped_column(
        String(255),
        nullable=True,
        index=True,
    )

    input_data: Mapped[dict] = mapped_column(
        JSON,
        default=dict,
        nullable=False,
    )

    action_snapshot: Mapped[dict | None] = mapped_column(
        JSON,
        default=None,
        nullable=True,
    )

    output_data: Mapped[dict | None] = mapped_column(
        JSON,
        nullable=True,
    )

    error_message: Mapped[str | None] = mapped_column(
        String(2000),
        nullable=True,
    )

    attempt_count: Mapped[int] = mapped_column(
        Integer,
        default=0,
        server_default="0",
        nullable=False,
    )

    max_attempts: Mapped[int] = mapped_column(
        Integer,
        default=3,
        server_default="3",
        nullable=False,
    )

    next_retry_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    locked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    locked_by: Mapped[str | None] = mapped_column(
        String(120),
        nullable=True,
    )

    requested_by: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )

    requires_approval: Mapped[bool] = mapped_column(
        default=False,
        nullable=False,
    )

    risk_level: Mapped[str] = mapped_column(
        String(20),
        default="low",
        server_default="low",
        nullable=False,
    )

    approved_by: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )

    approved_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    started_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        server_default=func.now(),
        nullable=False,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        server_default=func.now(),
        onupdate=lambda: datetime.now(UTC),
        nullable=False,
    )
