"""add automation execution event uniqueness

Revision ID: ce30aa640181
Revises: a495c1ff8f65
Create Date: 2026-12-21 13:08:20.589767

"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "ce30aa640181"
down_revision: str | Sequence[str] | None = "a495c1ff8f65"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_unique_constraint(
        "uq_automation_execution_event",
        "automation_executions",
        ["organization_id", "workflow_id", "trigger_event_id"],
    )


def downgrade() -> None:
    op.drop_constraint(
        "uq_automation_execution_event",
        "automation_executions",
        type_="unique",
    )
