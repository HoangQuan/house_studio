import datetime
import uuid
from sqlalchemy import Column, String, Text, Integer, DateTime, ForeignKey
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import relationship
from app.db.base import Base


class HouseRevision(Base):
    """Lưu từng phiên bản (bản nháp / bản lưu / bản AI vừa sửa) để có thể khôi phục bất kỳ mốc nào."""

    __tablename__ = "house_revisions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    design_id = Column(UUID(as_uuid=True), ForeignKey("house_designs.id", ondelete="CASCADE"), nullable=False, index=True)
    version = Column(Integer, nullable=False, index=True)
    source = Column(String(32), nullable=False, default="manual")  # manual | autosave_draft | ai_init | ai_chat | template
    note = Column(Text, nullable=True)

    config_json = Column(JSONB, nullable=False, default=dict)
    concept_json = Column(JSONB, nullable=True)
    thumbnail_url = Column(Text, nullable=True)

    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False, index=True)

    design = relationship("HouseDesign", back_populates="revisions")
