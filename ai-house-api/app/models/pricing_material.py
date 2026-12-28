import datetime
import uuid
from sqlalchemy import Boolean, Column, DateTime, Float, Integer, String, Text
from sqlalchemy.dialects.postgresql import UUID

from app.db.base import Base


class PricingMaterial(Base):
    """Bảng đơn giá vật liệu, định mức sơn & hạng mục dự toán để Admin tự điều chỉnh."""

    __tablename__ = "pricing_materials"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    code = Column(String(100), unique=True, nullable=False, index=True)
    name = Column(String(200), nullable=False)
    category = Column(String(50), nullable=False, default="paint", index=True)  # paint | construction | finishing | addon
    unit = Column(String(50), nullable=False, default="VNĐ/m²")
    unit_price = Column(Float, nullable=False, default=0.0)
    coverage_rate = Column(Float, nullable=True)  # VD: 10 m²/lít (sơn lót), 11 m²/lít (sơn phủ)
    description = Column(Text, nullable=False, default="")
    sort_order = Column(Integer, nullable=False, default=0)
    is_active = Column(Boolean, nullable=False, default=True)
    owner_company_id = Column(String(120), nullable=True, index=True)  # NULL = Hệ thống; có giá trị = Đơn giá riêng của Company Admin
    created_at = Column(DateTime, nullable=False, default=datetime.datetime.utcnow)
    updated_at = Column(
        DateTime,
        nullable=False,
        default=datetime.datetime.utcnow,
        onupdate=datetime.datetime.utcnow,
    )
