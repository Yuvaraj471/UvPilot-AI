"""create automation foundation

Revision ID: a495c1ff8f65
Revises: c1a3f1cdb0a9
Create Date: 2026-12-21 13:00:38.508783

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a495c1ff8f65"
down_revision: str | Sequence[str] | None = "c1a3f1cdb0a9"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "automation_workflows",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=150), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("trigger_type", sa.String(length=30), nullable=False),
        sa.Column("trigger_config", sa.JSON(), nullable=False),
        sa.Column("workflow_config", sa.JSON(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("created_by", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "trigger_type IN ('event', 'scheduled', 'manual')",
            name="ck_automation_workflow_trigger_type",
        ),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_automation_workflows_created_by"),
        "automation_workflows",
        ["created_by"],
        unique=False,
    )
    op.create_index(
        op.f("ix_automation_workflows_is_active"),
        "automation_workflows",
        ["is_active"],
        unique=False,
    )
    op.create_index(
        op.f("ix_automation_workflows_organization_id"),
        "automation_workflows",
        ["organization_id"],
        unique=False,
    )

    op.create_table(
        "automation_executions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("workflow_id", sa.Uuid(), nullable=False),
        sa.Column("status", sa.String(length=30), nullable=False),
        sa.Column("trigger_event_id", sa.String(length=255), nullable=True),
        sa.Column("input_data", sa.JSON(), nullable=False),
        sa.Column("output_data", sa.JSON(), nullable=True),
        sa.Column("error_message", sa.String(length=2000), nullable=True),
        sa.Column("requires_approval", sa.Boolean(), nullable=False),
        sa.Column("approved_by", sa.Uuid(), nullable=True),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            (
                "status IN ('pending', 'running', 'completed', "
                "'failed', 'cancelled', 'awaiting_approval')"
            ),
            name="ck_automation_execution_status",
        ),
        sa.ForeignKeyConstraint(["approved_by"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["workflow_id"],
            ["automation_workflows.id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_automation_executions_organization_id"),
        "automation_executions",
        ["organization_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_automation_executions_status"),
        "automation_executions",
        ["status"],
        unique=False,
    )
    op.create_index(
        op.f("ix_automation_executions_trigger_event_id"),
        "automation_executions",
        ["trigger_event_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_automation_executions_workflow_id"),
        "automation_executions",
        ["workflow_id"],
        unique=False,
    )

    op.create_table(
        "automation_execution_logs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("execution_id", sa.Uuid(), nullable=False),
        sa.Column("step_name", sa.String(length=150), nullable=False),
        sa.Column("log_level", sa.String(length=20), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("details", sa.JSON(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["execution_id"],
            ["automation_executions.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_automation_execution_logs_created_at"),
        "automation_execution_logs",
        ["created_at"],
        unique=False,
    )
    op.create_index(
        op.f("ix_automation_execution_logs_execution_id"),
        "automation_execution_logs",
        ["execution_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_automation_execution_logs_organization_id"),
        "automation_execution_logs",
        ["organization_id"],
        unique=False,
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index(
        op.f("ix_automation_execution_logs_organization_id"),
        table_name="automation_execution_logs",
    )
    op.drop_index(
        op.f("ix_automation_execution_logs_execution_id"),
        table_name="automation_execution_logs",
    )
    op.drop_index(
        op.f("ix_automation_execution_logs_created_at"),
        table_name="automation_execution_logs",
    )
    op.drop_table("automation_execution_logs")

    op.drop_index(
        op.f("ix_automation_executions_workflow_id"),
        table_name="automation_executions",
    )
    op.drop_index(
        op.f("ix_automation_executions_trigger_event_id"),
        table_name="automation_executions",
    )
    op.drop_index(
        op.f("ix_automation_executions_status"),
        table_name="automation_executions",
    )
    op.drop_index(
        op.f("ix_automation_executions_organization_id"),
        table_name="automation_executions",
    )
    op.drop_table("automation_executions")

    op.drop_index(
        op.f("ix_automation_workflows_organization_id"),
        table_name="automation_workflows",
    )
    op.drop_index(
        op.f("ix_automation_workflows_is_active"),
        table_name="automation_workflows",
    )
    op.drop_index(
        op.f("ix_automation_workflows_created_by"),
        table_name="automation_workflows",
    )
    op.drop_table("automation_workflows")
