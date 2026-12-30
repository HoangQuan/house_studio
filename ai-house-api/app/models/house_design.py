import datetime
import uuid
from sqlalchemy import BigInteger, Boolean, Column, String, Text, Integer, DateTime, ForeignKey
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import relationship
from app.db.base import Base


class HouseDesign(Base):
    """
    Dự án thiết kế ngôi nhà của người dùng (hỗ trợ cả bản nháp tự động lưu lẫn bản lưu chính thức).
    Theo mẫu MuseGameDraft của lms_api: status ('draft' | 'saved' | 'published') + current_version.
    """

    __tablename__ = "house_designs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(String(64), nullable=True, index=True)          # UUID user khi đăng nhập
    guest_session_id = Column(String(120), nullable=True, index=True) # ID trình duyệt cho khách chưa login
    client_ip = Column(String(64), nullable=True, index=True)         # IP thực của người tạo/cập nhật thiết kế
    template_slug = Column(String(100), nullable=True, index=True)    # Mẫu nhà gốc (nếu tạo từ mẫu)

    name = Column(String(255), nullable=False, default="Thiết kế nhà mới")
    author_name = Column(String(200), nullable=True)
    status = Column(String(32), nullable=False, default="draft", server_default="draft", index=True)
    is_public = Column(Boolean, nullable=False, default=False, server_default="false", index=True)
    current_version = Column(Integer, nullable=False, default=1, server_default="1")

    config_json = Column(JSONB, nullable=False, default=dict)
    concept_json = Column(JSONB, nullable=True)
    land_photo_url = Column(Text, nullable=True)
    composite_image_url = Column(Text, nullable=True)
    composite_gallery_json = Column(JSONB, nullable=False, default=list, server_default="'[]'::jsonb")
    thumbnail_url = Column(Text, nullable=True)
    view_count = Column(Integer, nullable=False, default=0, server_default="0")
    like_count = Column(Integer, nullable=False, default=0, server_default="0")

    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False, index=True)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow, nullable=False, index=True)

    revisions = relationship(
        "HouseRevision",
        back_populates="design",
        cascade="all, delete-orphan",
        order_by="HouseRevision.version.desc()",
    )
    chat_messages = relationship(
        "DesignChatMessage",
        back_populates="design",
        cascade="all, delete-orphan",
        order_by="DesignChatMessage.timestamp_ms.asc(), DesignChatMessage.created_at.asc()",
    )


class DesignChatMessage(Base):
    """Lịch sử hội thoại với Trợ lý Kiến trúc AI gắn theo từng thiết kế (theo chuẩn LMS-AI)."""

    __tablename__ = "design_chat_messages"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    design_id = Column(
        UUID(as_uuid=True),
        ForeignKey("house_designs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    client_msg_id = Column(String(80), nullable=True, index=True)
    role = Column(String(16), nullable=False, default="user")  # user | assistant
    content = Column(Text, nullable=False, default="")
    image_url = Column(Text, nullable=True)
    applied_changes = Column(JSONB, nullable=False, default=list)
    timestamp_ms = Column(BigInteger, nullable=True, index=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False, index=True)

    design = relationship("HouseDesign", back_populates="chat_messages")
