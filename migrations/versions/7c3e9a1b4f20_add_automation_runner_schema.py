"""add automation runner schema

Revision ID: 7c3e9a1b4f20
Revises: 4a228fe18ba2
Create Date: 2026-12-29 15:20:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "7c3e9a1b4f20"
down_revision: str | Sequence[str] | None = "4a228fe18ba2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema with runner snapshot, retry, lease, and log constraints."""

    op.add_column(
        "automation_executions",
        sa.Column("action_snapshot", sa.JSON(), nullable=True),
    )
    op.add_column(
        "automation_executions",
        sa.Column(
            "attempt_count",
            sa.Integer(),
            server_default="0",
            nullable=False,
        ),
    )
    op.add_column(
        "automation_executions",
        sa.Column(
            "max_attempts",
            sa.Integer(),
            server_default="3",
            nullable=False,
        ),
    )
    op.add_column(
        "automation_executions",
        sa.Column("next_retry_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "automation_executions",
        sa.Column("locked_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "automation_executions",
        sa.Column("locked_by", sa.String(length=120), nullable=True),
    )
    op.add_column(
        "automation_executions",
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )

    op.create_index(
        "ix_automation_executions_poll",
        "automation_executions",
        ["status", "next_retry_at", "created_at"],
        unique=False,
    )
    op.create_index(
        "ix_automation_executions_status_locked_at",
        "automation_executions",
        ["status", "locked_at"],
        unique=False,
    )

    op.create_check_constraint(
        "ck_automation_execution_attempt_count",
        "automation_executions",
        "attempt_count >= 0",
    )
    op.create_check_constraint(
        "ck_automation_execution_max_attempts",
        "automation_executions",
        "max_attempts >= 1",
    )
    op.create_check_constraint(
        "ck_automation_execution_log_level",
        "automation_execution_logs",
        "log_level IN ('debug', 'info', 'warning', 'error', 'critical')",
    )


def downgrade() -> None:
    """Downgrade schema by removing runner constraints, indexes, and columns."""

    op.drop_constraint(
        "ck_automation_execution_log_level",
        "automation_execution_logs",
        type_="check",
    )
    op.drop_constraint(
        "ck_automation_execution_max_attempts",
        "automation_executions",
        type_="check",
    )
    op.drop_constraint(
        "ck_automation_execution_attempt_count",
        "automation_executions",
        type_="check",
    )

    op.drop_index(
        "ix_automation_executions_status_locked_at",
        table_name="automation_executions",
    )
    op.drop_index(
        "ix_automation_executions_poll",
        table_name="automation_executions",
    )

    op.drop_column("automation_executions", "updated_at")
    op.drop_column("automation_executions", "locked_by")
    op.drop_column("automation_executions", "locked_at")
    op.drop_column("automation_executions", "next_retry_at")
    op.drop_column("automation_executions", "max_attempts")
    op.drop_column("automation_executions", "attempt_count")
    op.drop_column("automation_executions", "action_snapshot")
