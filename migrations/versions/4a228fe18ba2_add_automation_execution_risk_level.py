"""add automation execution risk level

Revision ID: 4a228fe18ba2
Revises: 9f6bd140217d
Create Date: 2026-12-25 22:17:47.048795

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "4a228fe18ba2"
down_revision: str | Sequence[str] | None = "9f6bd140217d"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "automation_executions",
        sa.Column(
            "risk_level",
            sa.String(length=20),
            server_default="low",
            nullable=False,
        ),
    )

    op.create_check_constraint(
        "ck_automation_execution_risk_level",
        "automation_executions",
        "risk_level IN ('low', 'medium', 'high', 'critical')",
    )


def downgrade() -> None:
    op.drop_constraint(
        "ck_automation_execution_risk_level",
        "automation_executions",
        type_="check",
    )

    op.drop_column("automation_executions", "risk_level")
