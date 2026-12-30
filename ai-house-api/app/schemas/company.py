import datetime
from typing import Any, Dict, List, Optional
from uuid import UUID
from pydantic import BaseModel, Field


# ==================== PLANS & SUBSCRIPTIONS (LMS-AI MATRIX) ====================

class FeatureCatalogItemOut(BaseModel):
    key: str
    name: str
    category: str
    description: str = ""
    target_roles: List[str] = []


class QuotaCatalogItemOut(BaseModel):
    key: str
    name: str
    unit: str
    target_roles: List[str] = []
    description: str = ""


class PlanUpsertRequest(BaseModel):
    code: str = Field(..., min_length=2, max_length=64)
    name: str = Field(..., min_length=2, max_length=200)
    description: str = ""
    target_role: str = Field(default="COMPANY_ADMIN")  # USER | COMPANY_ADMIN
    billing_cycle: str = Field(default="MONTHLY")  # MONTHLY | YEARLY | LIFETIME
    price: float = Field(default=0.0, ge=0)
    yearly_discount_percent: int = Field(default=15, ge=0, le=100)
    features: List[str] = Field(default_factory=list)
    quotas: Dict[str, Any] = Field(default_factory=dict)
    is_active: bool = True
    is_featured: bool = False
    order_index: int = 0


class PlanOut(BaseModel):
    id: UUID
    code: str
    name: str
    description: Optional[str] = ""
    target_role: str
    billing_cycle: str
    price: float
    yearly_discount_percent: int
    features: List[str] = []
    quotas: Dict[str, Any] = {}
    is_active: bool
    is_featured: bool
    order_index: int
    active_subscribers_count: int = 0
    created_at: datetime.datetime
    updated_at: datetime.datetime

    class Config:
        from_attributes = True


class SubscriptionAssignRequest(BaseModel):
    user_id: UUID
    plan_id: UUID
    status: str = "ACTIVE"  # ACTIVE | GRACE_PERIOD | EXPIRED | CANCELLED
    duration_months: Optional[int] = None  # None or 0 = không thời hạn
    end_date: Optional[datetime.datetime] = None
    extra_features: List[str] = Field(default_factory=list)
    blocked_features: List[str] = Field(default_factory=list)
    custom_quotas: Dict[str, Any] = Field(default_factory=dict)
    admin_note: Optional[str] = None


class SubscriptionOut(BaseModel):
    id: UUID
    user_id: UUID
    plan_id: UUID
    plan_code: str = ""
    plan_name: str = ""
    target_role: str = ""
    status: str
    start_date: datetime.datetime
    end_date: Optional[datetime.datetime] = None
    assigned_by: str
    admin_note: Optional[str] = None
    extra_features: List[str] = []
    blocked_features: List[str] = []
    custom_quotas: Dict[str, Any] = {}
    user_name: str = ""
    user_email: str = ""
    user_role: str = ""
    user_company_name: Optional[str] = None
    effective_features: List[str] = []
    effective_quotas: Dict[str, Any] = {}
    created_at: datetime.datetime
    updated_at: datetime.datetime

    class Config:
        from_attributes = True


class EffectivePermissionsOut(BaseModel):
    plan_id: Optional[str] = None
    plan_code: str
    plan_name: str
    status: str
    end_date: Optional[datetime.datetime] = None
    features: List[str] = []
    quotas: Dict[str, Any] = {}
    usage: Dict[str, int] = {}
    is_unlimited: bool = False


class PlanMatrixBundleOut(BaseModel):
    feature_catalog: List[FeatureCatalogItemOut]
    quota_catalog: List[QuotaCatalogItemOut]
    plans: List[PlanOut]
    subscriptions: List[SubscriptionOut]


# ==================== MY CONTACTS (KHÁCH HÀNG / NHÀ CUNG CẤP / ĐỘI THỢ) ====================

class MyContactUpsertRequest(BaseModel):
    contact_type: str = Field(default="guest")  # guest | linked_user
    contact_role: str = Field(default="customer")  # customer | supplier | subcontractor
    user_id: Optional[UUID] = None
    full_name: str = Field(..., min_length=1, max_length=200)
    phone_number: Optional[str] = Field(default=None, max_length=40)
    email: Optional[str] = Field(default=None, max_length=255)
    address: Optional[str] = Field(default=None, max_length=300)
    avatar_url: Optional[str] = None
    company_name: Optional[str] = Field(default=None, max_length=200)
    specialty: Optional[str] = Field(default=None, max_length=200)
    tax_code: Optional[str] = Field(default=None, max_length=64)
    notes: Optional[str] = ""


class MyContactOut(BaseModel):
    id: UUID
    owner_company_id: str
    contact_type: str
    contact_role: str
    user_id: Optional[UUID] = None
    linked_user_email: Optional[str] = None
    linked_user_name: Optional[str] = None
    full_name: str
    phone_number: Optional[str] = None
    email: Optional[str] = None
    address: Optional[str] = None
    avatar_url: Optional[str] = None
    company_name: Optional[str] = None
    specialty: Optional[str] = None
    tax_code: Optional[str] = None
    notes: Optional[str] = ""
    project_count: int = 0
    created_at: datetime.datetime
    updated_at: datetime.datetime

    class Config:
        from_attributes = True


class UserSearchCandidateOut(BaseModel):
    id: UUID
    full_name: str
    email: str
    phone_number: Optional[str] = None
    address: Optional[str] = None
    avatar_url: Optional[str] = None
    role: str


# ==================== PROJECT SUPPLIERS, MILESTONES, TRANSACTIONS ====================

class ProjectSupplierInput(BaseModel):
    contact_id: UUID
    supply_scope: Optional[str] = ""
    notes: Optional[str] = ""


class ProjectSupplierOut(BaseModel):
    id: UUID
    project_id: UUID
    contact_id: UUID
    contact_name: str = ""
    contact_phone: Optional[str] = None
    contact_role: str = "supplier"
    company_name: Optional[str] = None
    specialty: Optional[str] = None
    supply_scope: str = ""
    notes: str = ""

    class Config:
        from_attributes = True


class ProjectMilestoneReorderRequest(BaseModel):
    milestone_ids: List[UUID] = Field(..., min_length=1)


class ProjectMilestoneUpsertRequest(BaseModel):
    phase: str = "structure"  # prep | foundation | structure | mep | finishing | handover
    code: str = "custom"
    title: str = Field(..., min_length=2, max_length=200)
    description: str = ""
    planned_date: Optional[datetime.date] = None
    actual_date: Optional[datetime.date] = None
    status: str = "pending"  # pending | in_progress | completed | skipped
    weight_percent: float = Field(default=5.0, ge=0, le=100)
    payment_trigger_percent: Optional[float] = Field(default=None, ge=0, le=100)
    payment_status: Optional[str] = None  # unpaid | partial | paid (tùy chọn chỉnh tay)
    sort_order: Optional[int] = None
    evidence_photos: Optional[List[str]] = None
    notes: str = ""
    cascade_shift_days: Optional[int] = None  # Nếu > 0 hoặc < 0: dịch chuyển ngày dự kiến của các mốc phía sau


class ProjectMilestoneOut(BaseModel):
    id: UUID
    project_id: UUID
    phase: str
    code: str
    title: str
    description: str = ""
    planned_date: Optional[datetime.date] = None
    actual_date: Optional[datetime.date] = None
    status: str
    is_delayed: bool = False
    delay_days: int = 0
    weight_percent: float
    payment_trigger_percent: Optional[float] = None
    payment_status: str = "none"  # none | unpaid | partial | paid
    expected_payment_amount: float = 0.0
    collected_amount: float = 0.0
    remaining_payment_amount: float = 0.0
    sort_order: int
    is_custom: bool
    evidence_photos: List[str] = []
    notes: str = ""

    class Config:
        from_attributes = True


class ProjectTransactionUpsertRequest(BaseModel):
    tx_type: str = Field(..., pattern="^(income|expense)$")
    category: str = Field(..., min_length=1, max_length=40)
    title: str = Field(..., min_length=1, max_length=255)
    amount: float = Field(..., gt=0)
    tx_date: datetime.date
    status: str = Field(default="paid")  # paid | planned
    payment_method: str = Field(default="bank_transfer")  # bank_transfer | cash | other
    milestone_id: Optional[UUID] = None
    counterparty_contact_id: Optional[UUID] = None
    counterparty_name: Optional[str] = None
    receipt_url: Optional[str] = None
    notes: str = ""


class ProjectTransactionOut(BaseModel):
    id: UUID
    project_id: UUID
    tx_type: str
    category: str
    title: str
    amount: float
    tx_date: datetime.date
    status: str
    payment_method: str
    milestone_id: Optional[UUID] = None
    milestone_title: Optional[str] = None
    counterparty_contact_id: Optional[UUID] = None
    counterparty_name: Optional[str] = None
    receipt_url: Optional[str] = None
    notes: str = ""
    created_at: datetime.datetime

    class Config:
        from_attributes = True


# ==================== CONSTRUCTION PROJECTS ====================

class ConstructionProjectCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=255)
    customer_contact_id: Optional[UUID] = None
    design_id: Optional[UUID] = None
    design_url: Optional[str] = None
    site_address: Optional[str] = Field(default=None, max_length=350)
    land_area_m2: Optional[float] = Field(default=None, ge=0)
    total_floor_area_m2: Optional[float] = Field(default=None, ge=0)
    floors: int = Field(default=2, ge=1, le=10)
    contract_type: str = Field(default="turnkey")  # turnkey | rough_only | interior | renovation
    status: str = Field(default="in_progress")
    start_date: datetime.date
    expected_end_date: datetime.date
    actual_end_date: Optional[datetime.date] = None
    contract_value: float = Field(default=0.0, ge=0)
    estimated_cost: float = Field(default=0.0, ge=0)
    site_manager_name: Optional[str] = Field(default=None, max_length=160)
    site_manager_phone: Optional[str] = Field(default=None, max_length=40)
    thumbnail_url: Optional[str] = None
    notes: str = ""
    suppliers: List[ProjectSupplierInput] = Field(default_factory=list)
    auto_generate_milestones: bool = True
    selected_milestone_codes: Optional[List[str]] = None


class ConstructionProjectUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=255)
    customer_contact_id: Optional[UUID] = None
    design_id: Optional[UUID] = None
    design_url: Optional[str] = None
    site_address: Optional[str] = Field(default=None, max_length=350)
    land_area_m2: Optional[float] = Field(default=None, ge=0)
    total_floor_area_m2: Optional[float] = Field(default=None, ge=0)
    floors: Optional[int] = Field(default=None, ge=1, le=10)
    contract_type: Optional[str] = None
    status: Optional[str] = None
    start_date: Optional[datetime.date] = None
    expected_end_date: Optional[datetime.date] = None
    actual_end_date: Optional[datetime.date] = None
    contract_value: Optional[float] = Field(default=None, ge=0)
    estimated_cost: Optional[float] = Field(default=None, ge=0)
    site_manager_name: Optional[str] = Field(default=None, max_length=160)
    site_manager_phone: Optional[str] = Field(default=None, max_length=40)
    thumbnail_url: Optional[str] = None
    notes: Optional[str] = None
    suppliers: Optional[List[ProjectSupplierInput]] = None


class ProjectVariationUpsertRequest(BaseModel):
    title: str = Field(..., min_length=2, max_length=255)
    description: str = ""
    variation_type: str = Field(default="addition", pattern="^(addition|deduction)$")
    amount: float = Field(..., gt=0)
    status: str = Field(default="pending")  # pending | approved | rejected
    recorded_date: datetime.date
    approved_date: Optional[datetime.date] = None
    evidence_url: Optional[str] = None
    notes: str = ""


class ProjectVariationOut(BaseModel):
    id: UUID
    project_id: UUID
    title: str
    description: str = ""
    variation_type: str
    amount: float
    status: str
    recorded_date: datetime.date
    approved_date: Optional[datetime.date] = None
    evidence_url: Optional[str] = None
    notes: str = ""
    created_at: datetime.datetime

    class Config:
        from_attributes = True


class ProjectFinanceSummaryOut(BaseModel):
    contract_value: float = 0.0
    approved_variation_net: float = 0.0
    adjusted_contract_value: float = 0.0
    pending_variation_count: int = 0
    variation_income_paid: float = 0.0
    variation_remaining: float = 0.0
    estimated_cost: float = 0.0
    total_income_paid: float = 0.0
    total_income_planned: float = 0.0
    total_expense_paid: float = 0.0
    total_expense_planned: float = 0.0
    net_cashflow: float = 0.0
    customer_receivable: float = 0.0
    budget_used_percent: float = 0.0
    expense_by_category: Dict[str, float] = {}


class ConstructionProjectSummaryOut(BaseModel):
    id: UUID
    code: str
    owner_company_id: str
    owner_company_name: Optional[str] = None
    name: str
    customer_contact_id: Optional[UUID] = None
    customer_name: Optional[str] = None
    customer_phone: Optional[str] = None
    customer_type: Optional[str] = None
    design_id: Optional[UUID] = None
    design_name: Optional[str] = None
    design_url: Optional[str] = None
    site_address: Optional[str] = None
    land_area_m2: Optional[float] = None
    total_floor_area_m2: Optional[float] = None
    floors: int
    contract_type: str
    status: str
    start_date: datetime.date
    expected_end_date: datetime.date
    actual_end_date: Optional[datetime.date] = None
    contract_value: float
    estimated_cost: float
    site_manager_name: Optional[str] = None
    site_manager_phone: Optional[str] = None
    thumbnail_url: Optional[str] = None
    notes: str = ""
    client_share_token: Optional[str] = None
    progress_percent: float = 0.0
    milestones_completed: int = 0
    milestones_total: int = 0
    delayed_milestones_count: int = 0
    next_milestone_title: Optional[str] = None
    next_milestone_date: Optional[datetime.date] = None
    suppliers_count: int = 0
    finance: ProjectFinanceSummaryOut
    created_at: datetime.datetime
    updated_at: datetime.datetime


class ConstructionProjectDetailOut(ConstructionProjectSummaryOut):
    customer: Optional[MyContactOut] = None
    suppliers: List[ProjectSupplierOut] = []
    milestones: List[ProjectMilestoneOut] = []
    transactions: List[ProjectTransactionOut] = []
    variations: List[ProjectVariationOut] = []


# ==================== CLIENT PROGRESS VIEW (READ-ONLY — ZERO INTERNAL COSTS!) ====================

class ClientPaymentRowOut(BaseModel):
    id: UUID
    title: str
    category: str
    amount: float
    tx_date: datetime.date
    status: str
    payment_method: str
    milestone_title: Optional[str] = None
    receipt_url: Optional[str] = None


class ClientProjectProgressOut(BaseModel):
    """Dữ liệu chỉ đọc dành riêng cho Chủ nhà xem tiến độ — TUYỆT ĐỐI KHÔNG chứa chi phí, nhà cung cấp hay lợi nhuận của nhà thầu."""
    project_id: UUID
    code: str
    name: str
    company_name: str
    site_address: Optional[str] = None
    land_area_m2: Optional[float] = None
    total_floor_area_m2: Optional[float] = None
    floors: int
    contract_type: str
    status: str
    start_date: datetime.date
    expected_end_date: datetime.date
    actual_end_date: Optional[datetime.date] = None
    site_manager_name: Optional[str] = None
    site_manager_phone: Optional[str] = None
    customer_name: Optional[str] = None
    design_id: Optional[UUID] = None
    design_name: Optional[str] = None
    design_url: Optional[str] = None
    thumbnail_url: Optional[str] = None
    progress_percent: float = 0.0
    milestones_completed: int = 0
    milestones_total: int = 0
    delayed_milestones_count: int = 0
    # Tài chính phía Chủ nhà (CHỈ tiền hợp đồng, phát sinh đã duyệt & tiền chủ nhà đã đóng)
    contract_value: float = 0.0
    approved_variation_net: float = 0.0
    adjusted_contract_value: float = 0.0
    total_customer_paid: float = 0.0
    customer_remaining: float = 0.0
    milestones: List[ProjectMilestoneOut] = []
    approved_variations: List[ProjectVariationOut] = []
    customer_payments: List[ClientPaymentRowOut] = []


class ClientProjectCardOut(BaseModel):
    project_id: UUID
    code: str
    name: str
    company_name: str
    status: str
    floors: int
    start_date: datetime.date
    expected_end_date: datetime.date
    progress_percent: float
    milestones_completed: int
    milestones_total: int
    client_share_token: Optional[str] = None
    thumbnail_url: Optional[str] = None


class CompanyDashboardOut(BaseModel):
    total_projects: int = 0
    active_projects: int = 0
    completed_projects: int = 0
    total_contacts: int = 0
    total_suppliers: int = 0
    total_income_paid: float = 0.0
    total_expense_paid: float = 0.0
    net_cashflow: float = 0.0
    total_receivable: float = 0.0
    delayed_milestones_total: int = 0
    upcoming_milestones: List[Dict[str, Any]] = []
    permissions: EffectivePermissionsOut


# ==================== COMPANY CUSTOM PRICING ====================

class CompanyPricingUpsertRequest(BaseModel):
    code: Optional[str] = Field(default=None, max_length=100)
    name: str = Field(..., min_length=2, max_length=200)
    category: str = Field(default="construction")  # construction | finishing | paint | addon
    unit: str = Field(default="VNĐ/m²", max_length=50)
    unit_price: float = Field(..., ge=0)
    coverage_rate: Optional[float] = Field(default=None, ge=0)
    description: str = ""
    is_active: bool = True


class CompanyPricingListOut(BaseModel):
    company_items: List[Dict[str, Any]] = []
    system_defaults: List[Dict[str, Any]] = []
    quota_limit: int = -1
    quota_used: int = 0
    can_edit: bool = True


# ==================== COMPANY CUSTOM CATALOG ASSETS (VẬT PHẨM & MẶT TIỀN RIÊNG — ĐỢT 3) ====================

class CompanyCatalogAssetUpsertRequest(BaseModel):
    override_slug: Optional[str] = Field(default=None, max_length=100)
    asset_type: str = Field(default="furniture", max_length=40)
    category: str = Field(default="living", max_length=40)
    kind: str = Field(default="custom_item", min_length=1, max_length=64)
    name: str = Field(..., min_length=2, max_length=200)
    description: str = ""
    icon: str = Field(default="📦", max_length=16)
    thumbnail_url: str = Field(default="", max_length=1000)
    default_color: Optional[str] = Field(default=None, max_length=20)
    metadata_json: Dict[str, Any] = Field(default_factory=dict)
    pricing_material_id: Optional[UUID] = None
    unit_price: Optional[float] = Field(default=None, ge=0)
    sort_order: int = 0
    is_active: bool = True


class CompanyCatalogListOut(BaseModel):
    company_items: List[Dict[str, Any]] = []
    system_defaults: List[Dict[str, Any]] = []
    quota_limit: int = -1
    quota_used: int = 0
    can_edit: bool = True
