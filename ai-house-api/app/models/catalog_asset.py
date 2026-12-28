import datetime
import uuid
from sqlalchemy import Column, String, Text, Boolean, Integer, Float, DateTime
from sqlalchemy.dialects.postgresql import UUID, JSONB
from app.db.base import Base


class CatalogAsset(Base):
    """
    Thư viện toàn bộ đồ vật & vật liệu kiến trúc lưu trong PostgreSQL:
    - furniture: giường, sofa, TV, tủ, thiết bị WC, thang máy, cửa, cửa sổ, rèm, vách tường...
    - wall_art: tranh treo tường nghệ thuật (tranh phong cảnh, trừu tượng, lá nhiệt đới...)
    - staircase: 5 kiểu cầu thang (bê tông đúc sẵn, gỗ, đá, kính, sắt)
    - wallpaper: 6 mẫu giấy dán tường / ốp lam
    - floor_tile: 5 loại đá hoa / sàn gỗ
    - ceiling: 4 kiểu trần nhà
    - roof: 5 kiểu mái nhà
    - facade: 4 kiểu mặt tiền nghệ thuật
    Mọi mục đều có `thumbnail_url` để người dùng nhìn hình trực quan trước khi chọn/kéo thả.
    """

    __tablename__ = "catalog_assets"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    slug = Column(String(100), unique=True, nullable=False, index=True)
    asset_type = Column(String(40), nullable=False, index=True)
    category = Column(String(40), nullable=False, default="living", index=True)
    kind = Column(String(64), nullable=False, index=True)

    name = Column(String(200), nullable=False)
    description = Column(Text, nullable=False, default="")
    icon = Column(String(16), nullable=False, default="📦")
    thumbnail_url = Column(Text, nullable=False)
    default_color = Column(String(20), nullable=True)
    metadata_json = Column(JSONB, nullable=False, default=dict)
    pricing_material_id = Column(UUID(as_uuid=True), nullable=True, index=True)  # Liên kết trực tiếp ID hạng mục đơn giá trong pricing_materials
    unit_price = Column(Float, nullable=True)  # Đơn giá riêng của vật phẩm (VNĐ), ưu tiên khi không gắn pricing_material_id
    owner_company_id = Column(String(120), nullable=True, index=True)  # NULL = Hệ thống; có giá trị = Vật phẩm riêng của Company Admin

    sort_order = Column(Integer, nullable=False, default=0, server_default="0")
    is_active = Column(Boolean, nullable=False, default=True, server_default="true", index=True)

    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow, nullable=False)
