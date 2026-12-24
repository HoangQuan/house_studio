"""add view_count to house_templates

Revision ID: 0008_add_template_view_count
Revises: 0007_add_user_profile_fields
Create Date: 2026-12-24 10:44:00.000000
"""

from alembic import op
import sqlalchemy as sa

revision = "0008_add_template_view_count"
down_revision = "0007_add_user_profile_fields"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {c["name"] for c in inspector.get_columns("house_templates")}
    if "view_count" not in cols:
        op.add_column(
            "house_templates",
            sa.Column("view_count", sa.Integer(), nullable=False, server_default="0"),
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {c["name"] for c in inspector.get_columns("house_templates")}
    if "view_count" in cols:
        op.drop_column("house_templates", "view_count")
