"""add pricing_materials table for admin-managed paint and construction unit prices

Revision ID: 0006_add_pricing_materials
Revises: 0005_add_is_public_to_designs
Create Date: 2026-12-23
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0006_add_pricing_materials"
down_revision: Union[str, None] = "0005_add_is_public_to_designs"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "pricing_materials" not in inspector.get_table_names():
        op.create_table(
            "pricing_materials",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
            sa.Column("code", sa.String(100), nullable=False, unique=True),
            sa.Column("name", sa.String(200), nullable=False),
            sa.Column("category", sa.String(50), nullable=False, server_default="paint"),
            sa.Column("unit", sa.String(50), nullable=False, server_default="VNĐ/m²"),
            sa.Column("unit_price", sa.Float(), nullable=False, server_default="0"),
            sa.Column("coverage_rate", sa.Float(), nullable=True),
            sa.Column("description", sa.Text(), nullable=False, server_default=""),
            sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default="true"),
            sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
            sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        )
        op.create_index("ix_pricing_materials_code", "pricing_materials", ["code"], unique=True)
        op.create_index("ix_pricing_materials_category", "pricing_materials", ["category"])


def downgrade() -> None:
    op.drop_index("ix_pricing_materials_category", table_name="pricing_materials")
    op.drop_index("ix_pricing_materials_code", table_name="pricing_materials")
    op.drop_table("pricing_materials")
