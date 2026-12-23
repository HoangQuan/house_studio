"""add is_public and author_name to house_designs

Revision ID: 0005_add_is_public_to_designs
Revises: 0004_add_design_views_likes
Create Date: 2026-12-23
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "0005_add_is_public_to_designs"
down_revision: Union[str, None] = "0004_add_design_views_likes"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("ALTER TABLE house_designs ADD COLUMN IF NOT EXISTS author_name VARCHAR(200)")
    op.execute("ALTER TABLE house_designs ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT FALSE")
    op.execute("CREATE INDEX IF NOT EXISTS ix_house_designs_is_public ON house_designs (is_public)")


def downgrade() -> None:
    op.drop_index("ix_house_designs_is_public", table_name="house_designs")
    op.drop_column("house_designs", "is_public")
    op.drop_column("house_designs", "author_name")
