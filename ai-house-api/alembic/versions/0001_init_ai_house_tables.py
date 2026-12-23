"""init ai_house tables

Revision ID: 0001_init_ai_house
Revises:
Create Date: 2026-12-23
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0001_init_ai_house"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "house_templates",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("slug", sa.String(100), nullable=False, unique=True),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("category", sa.String(50), nullable=False, server_default="townhouse"),
        sa.Column("tag", sa.String(80), nullable=False, server_default=""),
        sa.Column("summary", sa.Text(), nullable=False, server_default=""),
        sa.Column("specs_label", sa.String(120), nullable=False, server_default=""),
        sa.Column("main_hex", sa.String(16), nullable=False, server_default="#F4F3EE"),
        sa.Column("accent_hex", sa.String(16), nullable=False, server_default="#DDD0B8"),
        sa.Column("roof_hex", sa.String(16), nullable=False, server_default="#546873"),
        sa.Column("sample_prompt", sa.Text(), nullable=False, server_default=""),
        sa.Column("preset_json", postgresql.JSONB(), nullable=False),
        sa.Column("thumbnail_url", sa.Text(), nullable=True),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_house_templates_slug", "house_templates", ["slug"])
    op.create_index("ix_house_templates_category", "house_templates", ["category"])
    op.create_index("ix_house_templates_is_active", "house_templates", ["is_active"])

    op.create_table(
        "house_designs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", sa.String(64), nullable=True),
        sa.Column("guest_session_id", sa.String(120), nullable=True),
        sa.Column("template_slug", sa.String(100), nullable=True),
        sa.Column("name", sa.String(255), nullable=False, server_default="Thiết kế nhà mới"),
        sa.Column("status", sa.String(32), nullable=False, server_default="draft"),
        sa.Column("current_version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("config_json", postgresql.JSONB(), nullable=False),
        sa.Column("concept_json", postgresql.JSONB(), nullable=True),
        sa.Column("land_photo_url", sa.Text(), nullable=True),
        sa.Column("composite_image_url", sa.Text(), nullable=True),
        sa.Column("thumbnail_url", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_house_designs_user_id", "house_designs", ["user_id"])
    op.create_index("ix_house_designs_guest_session_id", "house_designs", ["guest_session_id"])
    op.create_index("ix_house_designs_status", "house_designs", ["status"])
    op.create_index("ix_house_designs_updated_at", "house_designs", ["updated_at"])

    op.create_table(
        "house_revisions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "design_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("house_designs.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("source", sa.String(32), nullable=False, server_default="manual"),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("config_json", postgresql.JSONB(), nullable=False),
        sa.Column("concept_json", postgresql.JSONB(), nullable=True),
        sa.Column("thumbnail_url", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_house_revisions_design_id", "house_revisions", ["design_id"])
    op.create_index("ix_house_revisions_version", "house_revisions", ["version"])

    op.create_table(
        "ai_call_logs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", sa.String(64), nullable=True),
        sa.Column("guest_session_id", sa.String(120), nullable=True),
        sa.Column(
            "design_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("house_designs.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("stage", sa.String(48), nullable=False),
        sa.Column("provider", sa.String(32), nullable=False),
        sa.Column("used_model", sa.String(120), nullable=True),
        sa.Column("node_base_url", sa.String(255), nullable=True),
        sa.Column("muse_job_id", sa.String(64), nullable=True),
        sa.Column("prompt_text", sa.Text(), nullable=False),
        sa.Column("response_text", sa.Text(), nullable=True),
        sa.Column("response_json", postgresql.JSONB(), nullable=True),
        sa.Column("input_token", sa.Integer(), nullable=True),
        sa.Column("output_token", sa.Integer(), nullable=True),
        sa.Column("latency_ms", sa.Float(), nullable=True),
        sa.Column("status", sa.String(24), nullable=False, server_default="success"),
        sa.Column("http_status", sa.Integer(), nullable=True),
        sa.Column("error_detail", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_ai_call_logs_design_id", "ai_call_logs", ["design_id"])
    op.create_index("ix_ai_call_logs_stage", "ai_call_logs", ["stage"])
    op.create_index("ix_ai_call_logs_provider", "ai_call_logs", ["provider"])
    op.create_index("ix_ai_call_logs_created_at", "ai_call_logs", ["created_at"])

    op.create_table(
        "muse_jobs",
        sa.Column("job_id", sa.String(64), primary_key=True),
        sa.Column("action", sa.String(64), nullable=False),
        sa.Column("user_id", sa.String(64), nullable=True),
        sa.Column("design_id", sa.String(64), nullable=True),
        sa.Column("base_version", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("reply_to", sa.String(500), nullable=True),
        sa.Column("attempt", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("job_token_hash", sa.String(128), nullable=False),
        sa.Column("node_base_url", sa.String(255), nullable=True),
        sa.Column("node_request_id", sa.String(128), nullable=True),
        sa.Column("status", sa.String(32), nullable=False, server_default="queued"),
        sa.Column("last_seq", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("text", sa.Text(), nullable=True),
        sa.Column("result", sa.JSON(), nullable=True),
        sa.Column("image_url", sa.Text(), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("events", sa.JSON(), nullable=True),
        sa.Column("reconciled", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("slot_released", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("duration_seconds", sa.Float(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("started_at", sa.DateTime(), nullable=True),
        sa.Column("last_event_at", sa.DateTime(), nullable=True),
        sa.Column("finished_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_muse_jobs_status", "muse_jobs", ["status"])
    op.create_index("ix_muse_jobs_design_id", "muse_jobs", ["design_id"])


def downgrade() -> None:
    op.drop_table("muse_jobs")
    op.drop_table("ai_call_logs")
    op.drop_table("house_revisions")
    op.drop_table("house_designs")
    op.drop_table("house_templates")
