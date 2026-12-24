"""add avatar_url and address to users

Revision ID: 0007_add_user_profile_fields
Revises: 0006_add_pricing_materials
Create Date: 2026-12-24 09:52:00.000000
"""

from alembic import op
import sqlalchemy as sa

revision = "0007_add_user_profile_fields"
down_revision = "0006_add_pricing_materials"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {c["name"] for c in inspector.get_columns("users")}
    if "avatar_url" not in cols:
        op.add_column("users", sa.Column("avatar_url", sa.Text(), nullable=True))
    if "address" not in cols:
        op.add_column("users", sa.Column("address", sa.String(length=300), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {c["name"] for c in inspector.get_columns("users")}
    if "address" in cols:
        op.drop_column("users", "address")
    if "avatar_url" in cols:
        op.drop_column("users", "avatar_url")
