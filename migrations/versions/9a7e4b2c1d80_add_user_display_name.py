"""add user display_name

Revision ID: 9a7e4b2c1d80
Revises: 8d4f2a9c1e30
Create Date: 2026-12-30 23:32:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "9a7e4b2c1d80"
down_revision: str | Sequence[str] | None = "8d4f2a9c1e30"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add nullable display_name column to users."""

    op.add_column(
        "users",
        sa.Column("display_name", sa.String(length=120), nullable=True),
    )


def downgrade() -> None:
    """Remove display_name column from users."""

    op.drop_column("users", "display_name")
