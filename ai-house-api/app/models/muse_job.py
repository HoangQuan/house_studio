import datetime
from sqlalchemy import Column, String, Text, Integer, Float, Boolean, DateTime, JSON
from app.db.base import Base


class MuseJob(Base):
    """Bảng quản lý tác vụ bất đồng bộ Reply-To v2 của Muse AI (bê chuẩn từ lms_api)."""

    __tablename__ = "muse_jobs"

    job_id = Column(String(64), primary_key=True, index=True)
    action = Column(String(64), nullable=False, index=True)
    user_id = Column(String(64), nullable=True, index=True)
    design_id = Column(String(64), nullable=True, index=True)
    base_version = Column(Integer, default=0, server_default="0", nullable=False)
    reply_to = Column(String(500), nullable=True)

    attempt = Column(Integer, default=1, server_default="1", nullable=False)
    job_token_hash = Column(String(128), nullable=False)
    node_base_url = Column(String(255), nullable=True)
    node_request_id = Column(String(128), nullable=True)

    status = Column(String(32), default="queued", server_default="queued", nullable=False, index=True)
    last_seq = Column(Integer, default=0, server_default="0", nullable=False)
    note = Column(Text, nullable=True)
    text = Column(Text, nullable=True)
    result = Column(JSON, nullable=True)
    image_url = Column(Text, nullable=True)
    error = Column(Text, nullable=True)
    events = Column(JSON, nullable=True)

    reconciled = Column(Boolean, default=False, server_default="false", nullable=False)
    slot_released = Column(Boolean, default=False, server_default="false", nullable=False)
    duration_seconds = Column(Float, nullable=True)

    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False, index=True)
    started_at = Column(DateTime, nullable=True)
    last_event_at = Column(DateTime, nullable=True)
    finished_at = Column(DateTime, nullable=True)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow, nullable=False)
