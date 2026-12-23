import datetime
import uuid
from sqlalchemy import Column, DateTime, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID
from app.db.base import Base


class DesignLike(Base):
    """Bảng lưu lượt thích của từng user đã đăng nhập (chống like trùng bằng unique constraint)."""

    __tablename__ = "design_likes"
    __table_args__ = (UniqueConstraint("design_key", "user_id", name="uq_design_likes_key_user"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    design_key = Column(String(120), nullable=False, index=True)  # UUID của house_designs hoặc slug tpl-*
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False)


class DesignComment(Base):
    """Bảng lưu bình luận / nhận xét của bạn bè & người dùng đã đăng nhập trên trang tham quan 3D."""

    __tablename__ = "design_comments"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    design_key = Column(String(120), nullable=False, index=True)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    author_name = Column(String(200), nullable=False)
    content = Column(Text, nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False, index=True)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow, nullable=False)
