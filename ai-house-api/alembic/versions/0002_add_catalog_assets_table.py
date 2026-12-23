"""add catalog_assets table

Revision ID: 0002_add_catalog_assets
Revises: 0001_init_ai_house
Create Date: 2026-12-23
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0002_add_catalog_assets"
down_revision: Union[str, None] = "0001_init_ai_house"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "catalog_assets",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("slug", sa.String(100), nullable=False, unique=True),
        sa.Column("asset_type", sa.String(40), nullable=False),
        sa.Column("category", sa.String(40), nullable=False, server_default="living"),
        sa.Column("kind", sa.String(64), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("icon", sa.String(16), nullable=False, server_default="📦"),
        sa.Column("thumbnail_url", sa.Text(), nullable=False),
        sa.Column("default_color", sa.String(20), nullable=True),
        sa.Column("metadata_json", postgresql.JSONB(), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_catalog_assets_slug", "catalog_assets", ["slug"])
    op.create_index("ix_catalog_assets_asset_type", "catalog_assets", ["asset_type"])
    op.create_index("ix_catalog_assets_category", "catalog_assets", ["category"])
    op.create_index("ix_catalog_assets_kind", "catalog_assets", ["kind"])


def downgrade() -> None:
    op.drop_table("catalog_assets")
