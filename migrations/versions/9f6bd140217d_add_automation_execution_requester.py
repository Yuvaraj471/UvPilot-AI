"""add automation execution requester

Revision ID: 9f6bd140217d
Revises: ce30aa640181
Create Date: 2026-12-25 21:59:15.000229

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "9f6bd140217d"
down_revision: str | Sequence[str] | None = "ce30aa640181"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""

    op.add_column(
        "automation_executions",
        sa.Column("requested_by", sa.Uuid(), nullable=True),
    )

    op.create_foreign_key(
        "fk_automation_executions_requested_by_users",
        "automation_executions",
        "users",
        ["requested_by"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    """Downgrade schema."""

    op.drop_constraint(
        "fk_automation_executions_requested_by_users",
        "automation_executions",
        type_="foreignkey",
    )

    op.drop_column("automation_executions", "requested_by")
