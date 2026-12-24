import datetime
import uuid
from sqlalchemy import Column, String, Text, Boolean, Integer, DateTime
from sqlalchemy.dialects.postgresql import UUID, JSONB
from app.db.base import Base


class HouseTemplate(Base):
    """Lưu các mẫu nhà tham khảo chuẩn (admin quản lý, frontend hiển thị cho người dùng lấy cảm hứng)."""

    __tablename__ = "house_templates"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    slug = Column(String(100), unique=True, nullable=False, index=True)
    name = Column(String(255), nullable=False)
    category = Column(String(50), nullable=False, default="townhouse", index=True)  # townhouse | villa | curved
    tag = Column(String(80), nullable=False, default="")
    summary = Column(Text, nullable=False, default="")
    specs_label = Column(String(120), nullable=False, default="")
    main_hex = Column(String(16), nullable=False, default="#F4F3EE")
    accent_hex = Column(String(16), nullable=False, default="#DDD0B8")
    roof_hex = Column(String(16), nullable=False, default="#546873")
    sample_prompt = Column(Text, nullable=False, default="")
    preset_json = Column(JSONB, nullable=False, default=dict)
    thumbnail_url = Column(Text, nullable=True)
    view_count = Column(Integer, nullable=False, default=0, server_default="0")
    sort_order = Column(Integer, nullable=False, default=0, server_default="0")
    is_active = Column(Boolean, nullable=False, default=True, server_default="true", index=True)

    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow, nullable=False)
