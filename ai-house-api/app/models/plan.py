import datetime
import uuid
from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import relationship

from app.db.base import Base


class Plan(Base):
    """
    Bảng cấu hình Gói dịch vụ & Ma trận Tính năng (tham khảo chuẩn LMS-AI):
    - target_role: 'USER' | 'COMPANY_ADMIN'
    - features: danh sách feature_key được mở trong gói
    - quotas: dict hạn mức số lượng (-1 = không giới hạn), VD:
        {
          "max_designs": 15,
          "max_projects": 3,
          "max_contacts": 50,
          "daily_ai_renders": 10,
          "max_custom_catalog_items": 20,
          "max_custom_pricing_items": 30
        }
    """

    __tablename__ = "plans"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    code = Column(String(64), unique=True, index=True, nullable=False)
    name = Column(String(200), nullable=False)
    description = Column(Text, nullable=True, default="")
    target_role = Column(String(32), nullable=False, default="COMPANY_ADMIN", index=True)
    billing_cycle = Column(String(24), nullable=False, default="MONTHLY")  # MONTHLY | YEARLY | LIFETIME
    price = Column(Float, nullable=False, default=0.0)
    yearly_discount_percent = Column(Integer, nullable=False, default=15)
    features = Column(JSONB, nullable=False, default=list)
    quotas = Column(JSONB, nullable=False, default=dict)
    is_active = Column(Boolean, nullable=False, default=True, index=True)
    is_featured = Column(Boolean, nullable=False, default=False)
    order_index = Column(Integer, nullable=False, default=0)

    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow, nullable=False)
    deleted_at = Column(DateTime, nullable=True)

    subscriptions = relationship("Subscription", back_populates="plan")


class Subscription(Base):
    """
    Bảng gán gói & ghi đè đặc quyền cho từng User / Company Admin (theo chuẩn LMS-AI).
    Cho phép Admin tổng gán gói + mở thêm/khóa riêng từng tính năng + tùy chỉnh hạn mức riêng cho từng công ty.
    """

    __tablename__ = "subscriptions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    plan_id = Column(UUID(as_uuid=True), ForeignKey("plans.id"), nullable=False, index=True)
    status = Column(String(24), nullable=False, default="ACTIVE", index=True)  # ACTIVE | GRACE_PERIOD | EXPIRED | CANCELLED
    start_date = Column(DateTime, default=datetime.datetime.utcnow, nullable=False)
    end_date = Column(DateTime, nullable=True)  # None = không thời hạn
    assigned_by = Column(String(40), nullable=False, default="ADMIN_MANUAL")  # SYSTEM_AUTO | ADMIN_MANUAL
    admin_note = Column(Text, nullable=True)

    # Custom overrides cho từng tài khoản/công ty
    extra_features = Column(JSONB, nullable=False, default=list)
    blocked_features = Column(JSONB, nullable=False, default=list)
    custom_quotas = Column(JSONB, nullable=False, default=dict)

    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow, nullable=False)
    deleted_at = Column(DateTime, nullable=True)

    user = relationship("User", foreign_keys=[user_id])
    plan = relationship("Plan", back_populates="subscriptions")
