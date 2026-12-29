import datetime
import uuid
from sqlalchemy import Boolean, Column, Date, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import relationship

from app.db.base import Base


class MyContact(Base):
    """
    Bảng danh bạ Khách hàng / Nhà cung cấp / Đội thợ của Company Admin (my_contacts).
    - Giống cấu trúc User thường + thêm user_id để liên kết tài khoản User trên hệ thống nếu có.
    - contact_type: 'guest' (tạo riêng chưa có tài khoản) | 'linked_user' (liên kết với users.id)
    - contact_role: 'customer' (Khách hàng / Chủ nhà) | 'supplier' (Nhà cung cấp VLXD) | 'subcontractor' (Thầu phụ / Đội thợ)
    """

    __tablename__ = "my_contacts"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    owner_company_id = Column(String(120), nullable=False, index=True)
    contact_type = Column(String(24), nullable=False, default="guest", index=True)  # guest | linked_user
    contact_role = Column(String(32), nullable=False, default="customer", index=True)  # customer | supplier | subcontractor
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)

    full_name = Column(String(200), nullable=False)
    phone_number = Column(String(40), nullable=True, index=True)
    email = Column(String(255), nullable=True, index=True)
    address = Column(String(300), nullable=True)
    avatar_url = Column(Text, nullable=True)
    company_name = Column(String(200), nullable=True)  # Tên cửa hàng VLXD / công ty / tổ đội
    specialty = Column(String(200), nullable=True)  # VD: "Sắt thép & Xi măng", "Bê tông tươi", "Đội điện nước"
    tax_code = Column(String(64), nullable=True)
    notes = Column(Text, nullable=True, default="")
    is_active = Column(Boolean, nullable=False, default=True, index=True)

    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False, index=True)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow, nullable=False)
    deleted_at = Column(DateTime, nullable=True)

    linked_user = relationship("User", foreign_keys=[user_id])


class ConstructionProject(Base):
    """
    Bảng Quản lý Công trình (Dự án thi công) của Company Admin / Admin.
    Hỗ trợ 1 công ty tạo nhiều công trình, gắn khách hàng (my_contacts), nhiều nhà cung cấp (project_suppliers),
    bản thiết kế 3D (house_designs), timeline mốc chuẩn xây dựng (project_milestones) và sổ thu-chi (project_transactions).
    """

    __tablename__ = "construction_projects"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    code = Column(String(40), nullable=False, index=True)
    owner_company_id = Column(String(120), nullable=False, index=True)
    name = Column(String(255), nullable=False)

    customer_contact_id = Column(UUID(as_uuid=True), ForeignKey("my_contacts.id", ondelete="SET NULL"), nullable=True, index=True)
    design_id = Column(UUID(as_uuid=True), ForeignKey("house_designs.id", ondelete="SET NULL"), nullable=True, index=True)
    design_url = Column(Text, nullable=True)  # Link bản thiết kế 3D Ngôi Nhà Số hoặc link bản vẽ (Google Drive, PDF...)

    site_address = Column(String(350), nullable=True)
    land_area_m2 = Column(Float, nullable=True)
    total_floor_area_m2 = Column(Float, nullable=True)
    floors = Column(Integer, nullable=False, default=2)
    contract_type = Column(String(32), nullable=False, default="turnkey")  # turnkey | rough_only | interior | renovation
    status = Column(String(32), nullable=False, default="in_progress", index=True)  # planning | in_progress | paused | completed | warranty | cancelled

    start_date = Column(Date, nullable=False)
    expected_end_date = Column(Date, nullable=False)
    actual_end_date = Column(Date, nullable=True)

    contract_value = Column(Float, nullable=False, default=0.0)   # Giá trị hợp đồng ký với chủ nhà (VNĐ)
    estimated_cost = Column(Float, nullable=False, default=0.0)   # Ngân sách dự chi của nhà thầu (VNĐ)

    site_manager_name = Column(String(160), nullable=True)
    site_manager_phone = Column(String(40), nullable=True)
    thumbnail_url = Column(Text, nullable=True)
    notes = Column(Text, nullable=True, default="")
    client_share_token = Column(String(64), unique=True, nullable=True, index=True)  # Link chia sẻ tiến độ chỉ đọc cho Chủ nhà

    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False, index=True)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow, nullable=False)
    deleted_at = Column(DateTime, nullable=True)

    customer_contact = relationship("MyContact", foreign_keys=[customer_contact_id])
    design = relationship("HouseDesign", foreign_keys=[design_id])
    suppliers = relationship(
        "ProjectSupplier",
        back_populates="project",
        cascade="all, delete-orphan",
        order_by="ProjectSupplier.created_at.asc()",
    )
    milestones = relationship(
        "ProjectMilestone",
        back_populates="project",
        cascade="all, delete-orphan",
        order_by="ProjectMilestone.sort_order.asc()",
    )
    transactions = relationship(
        "ProjectTransaction",
        back_populates="project",
        cascade="all, delete-orphan",
        order_by="ProjectTransaction.tx_date.desc(), ProjectTransaction.created_at.desc()",
    )
    variations = relationship(
        "ProjectVariation",
        back_populates="project",
        cascade="all, delete-orphan",
        order_by="ProjectVariation.recorded_date.desc(), ProjectVariation.created_at.desc()",
    )


class ProjectSupplier(Base):
    """Liên kết 1 công trình với 1 hoặc nhiều Nhà cung cấp VLXD / Đội thợ từ bảng my_contacts."""

    __tablename__ = "project_suppliers"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id = Column(UUID(as_uuid=True), ForeignKey("construction_projects.id", ondelete="CASCADE"), nullable=False, index=True)
    contact_id = Column(UUID(as_uuid=True), ForeignKey("my_contacts.id", ondelete="CASCADE"), nullable=False, index=True)
    supply_scope = Column(String(200), nullable=True, default="")  # VD: "Sắt thép & Xi măng", "Bê tông tươi", "Điện nước"
    notes = Column(Text, nullable=True, default="")
    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False)

    project = relationship("ConstructionProject", back_populates="suppliers")
    contact = relationship("MyContact", foreign_keys=[contact_id])


class ProjectMilestone(Base):
    """Các mốc tiến độ thi công (động thổ, đổ móng, đổ sàn/mái dự kiến & thực tế, cất nóc, bàn giao...)."""

    __tablename__ = "project_milestones"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id = Column(UUID(as_uuid=True), ForeignKey("construction_projects.id", ondelete="CASCADE"), nullable=False, index=True)

    phase = Column(String(32), nullable=False, default="structure")  # prep | foundation | structure | mep | finishing | handover
    code = Column(String(64), nullable=False, default="custom")
    title = Column(String(200), nullable=False)
    description = Column(Text, nullable=False, default="")

    planned_date = Column(Date, nullable=True)
    actual_date = Column(Date, nullable=True)
    status = Column(String(24), nullable=False, default="pending")  # pending | in_progress | completed | skipped
    weight_percent = Column(Float, nullable=False, default=0.0)
    payment_trigger_percent = Column(Float, nullable=True)  # % HĐ gợi ý thu khi hoàn thành mốc
    payment_status = Column(String(24), nullable=False, default="unpaid")  # unpaid | partial | paid (đồng bộ tự động từ sổ thu-chi)
    sort_order = Column(Integer, nullable=False, default=0)
    is_custom = Column(Boolean, nullable=False, default=False)
    evidence_photos = Column(JSONB, nullable=False, default=list)
    notes = Column(Text, nullable=False, default="")

    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow, nullable=False)

    project = relationship("ConstructionProject", back_populates="milestones")


class ProjectTransaction(Base):
    """Sổ sách Thu – Chi (Tiền vào / Tiền ra) cho từng công trình."""

    __tablename__ = "project_transactions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id = Column(UUID(as_uuid=True), ForeignKey("construction_projects.id", ondelete="CASCADE"), nullable=False, index=True)
    owner_company_id = Column(String(120), nullable=False, index=True)

    tx_type = Column(String(16), nullable=False, index=True)  # income | expense
    category = Column(String(40), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    amount = Column(Float, nullable=False, default=0.0)
    tx_date = Column(Date, nullable=False, index=True)
    status = Column(String(24), nullable=False, default="paid")  # paid | planned
    payment_method = Column(String(24), nullable=False, default="bank_transfer")  # bank_transfer | cash | other

    milestone_id = Column(UUID(as_uuid=True), ForeignKey("project_milestones.id", ondelete="SET NULL"), nullable=True, index=True)
    counterparty_contact_id = Column(UUID(as_uuid=True), ForeignKey("my_contacts.id", ondelete="SET NULL"), nullable=True, index=True)
    counterparty_name = Column(String(200), nullable=True)
    receipt_url = Column(Text, nullable=True)
    notes = Column(Text, nullable=False, default="")

    created_by_user_id = Column(UUID(as_uuid=True), nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False, index=True)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow, nullable=False)

    project = relationship("ConstructionProject", back_populates="transactions")
    milestone = relationship("ProjectMilestone", foreign_keys=[milestone_id])
    counterparty_contact = relationship("MyContact", foreign_keys=[counterparty_contact_id])


class ProjectVariation(Base):
    """Phụ lục phát sinh tăng/giảm (+/-) trong quá trình thi công để quyết toán minh bạch với chủ nhà."""

    __tablename__ = "project_variations"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id = Column(UUID(as_uuid=True), ForeignKey("construction_projects.id", ondelete="CASCADE"), nullable=False, index=True)
    owner_company_id = Column(String(120), nullable=False, index=True)

    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=False, default="")
    variation_type = Column(String(24), nullable=False, default="addition")  # addition (+) | deduction (-)
    amount = Column(Float, nullable=False, default=0.0)
    status = Column(String(24), nullable=False, default="pending", index=True)  # pending | approved | rejected
    recorded_date = Column(Date, nullable=False, default=datetime.date.today)
    approved_date = Column(Date, nullable=True)
    evidence_url = Column(Text, nullable=True)
    notes = Column(Text, nullable=False, default="")

    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow, nullable=False)

    project = relationship("ConstructionProject", back_populates="variations")
