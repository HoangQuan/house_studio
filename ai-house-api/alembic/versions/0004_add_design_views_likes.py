"""add design views, design_likes and design_comments tables

Revision ID: 0004_add_design_views_likes
Revises: 0003_add_users
Create Date: 2026-12-23
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0004_add_design_views_likes"
down_revision: Union[str, None] = "0003_add_users"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("ALTER TABLE house_designs ADD COLUMN IF NOT EXISTS view_count INTEGER NOT NULL DEFAULT 0")
    op.execute("ALTER TABLE house_designs ADD COLUMN IF NOT EXISTS like_count INTEGER NOT NULL DEFAULT 0")

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "design_likes" not in existing_tables:
        op.create_table(
            "design_likes",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column("design_key", sa.String(120), nullable=False),
            sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.UniqueConstraint("design_key", "user_id", name="uq_design_likes_key_user"),
        )
        op.create_index("ix_design_likes_design_key", "design_likes", ["design_key"])
        op.create_index("ix_design_likes_user_id", "design_likes", ["user_id"])

    if "design_comments" not in existing_tables:
        op.create_table(
            "design_comments",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column("design_key", sa.String(120), nullable=False),
            sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("author_name", sa.String(200), nullable=False),
            sa.Column("content", sa.Text(), nullable=False),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("updated_at", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_design_comments_design_key", "design_comments", ["design_key"])
        op.create_index("ix_design_comments_user_id", "design_comments", ["user_id"])
        op.create_index("ix_design_comments_created_at", "design_comments", ["created_at"])


def downgrade() -> None:
    op.drop_table("design_comments")
    op.drop_table("design_likes")
    op.drop_column("house_designs", "like_count")
    op.drop_column("house_designs", "view_count")
