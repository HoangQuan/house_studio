from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from uuid import UUID
from pydantic import BaseModel, Field, field_serializer


class UserOut(BaseModel):
    id: UUID
    role: str
    full_name: str
    username: Optional[str] = None
    email: str
    phone_number: Optional[str] = None
    address: Optional[str] = None
    avatar_url: Optional[str] = None
    company_name: Optional[str] = None
    bio: Optional[str] = None
    plan: str
    is_active: bool
    created_at: datetime
    design_count: int = 0
    project_count: int = 0

    model_config = {"from_attributes": True}


class ProfileUpdateRequest(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=200)
    phone_number: Optional[str] = Field(default=None, max_length=40)
    address: Optional[str] = Field(default=None, max_length=300)
    company_name: Optional[str] = Field(default=None, max_length=200)
    bio: Optional[str] = Field(default=None, max_length=1000)
    avatar_url: Optional[str] = None


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=6, max_length=128)


class RegisterRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=200)
    email: str = Field(min_length=4, max_length=255)
    password: str = Field(min_length=6, max_length=128)
    phone_number: Optional[str] = None
    company_name: Optional[str] = None
    account_type: str = Field(default="user")  # "user" | "contractor"


class LoginRequest(BaseModel):
    identifier: str  # email or username
    password: str


class GoogleAuthRequest(BaseModel):
    id_token: str = Field(min_length=20)
    account_type: str = Field(default="user")  # "user" | "contractor"
    phone_number: Optional[str] = None
    company_name: Optional[str] = None


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut
    is_new_contractor_trial: bool = False
    trial_plan_name: Optional[str] = None
    trial_ends_at: Optional[datetime] = None


class AdminUserCreateRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=200)
    email: str
    username: Optional[str] = None
    password: str = Field(min_length=6, max_length=128)
    role: str = Field(default="USER")  # ADMIN | COMPANY_ADMIN | USER
    phone_number: Optional[str] = None
    company_name: Optional[str] = None
    plan: str = Field(default="free")


class AdminUserUpdateRequest(BaseModel):
    full_name: Optional[str] = None
    email: Optional[str] = None
    username: Optional[str] = None
    role: Optional[str] = None
    phone_number: Optional[str] = None
    address: Optional[str] = None
    company_name: Optional[str] = None
    bio: Optional[str] = None
    plan: Optional[str] = None
    is_active: Optional[bool] = None
    new_password: Optional[str] = None


class AdminTemplateUpsertRequest(BaseModel):
    slug: str
    name: str
    category: str = "townhouse"
    tag: str = ""
    summary: str = ""
    specs_label: str = ""
    main_hex: str = "#F4F3EE"
    accent_hex: str = "#B8895C"
    roof_hex: str = "#546873"
    sample_prompt: str = ""
    preset_json: Dict[str, Any] = Field(default_factory=dict)
    thumbnail_url: Optional[str] = None
    sort_order: int = 0
    is_active: bool = True


class AdminTemplateOut(BaseModel):
    id: UUID
    slug: str
    name: str
    category: str
    tag: str
    summary: str
    specs_label: str
    main_hex: str
    accent_hex: str
    roof_hex: str
    sample_prompt: str
    preset_json: Dict[str, Any]
    thumbnail_url: Optional[str] = None
    sort_order: int
    is_active: bool
    updated_at: datetime

    model_config = {"from_attributes": True}


class AdminCatalogUpsertRequest(BaseModel):
    slug: str
    asset_type: str = "furniture"
    category: str = "living"
    kind: str
    name: str
    description: str = ""
    icon: str = "📦"
    thumbnail_url: str
    default_color: Optional[str] = None
    metadata_json: Dict[str, Any] = Field(default_factory=dict)
    pricing_material_id: Optional[UUID] = None
    unit_price: Optional[float] = Field(default=None, ge=0)
    owner_company_id: Optional[str] = None
    sort_order: int = 0
    is_active: bool = True


class AdminCatalogOut(BaseModel):
    id: UUID
    slug: str
    asset_type: str
    category: str
    kind: str
    name: str
    description: str
    icon: str
    thumbnail_url: str
    default_color: Optional[str] = None
    metadata_json: Dict[str, Any]
    pricing_material_id: Optional[UUID] = None
    unit_price: Optional[float] = None
    owner_company_id: Optional[str] = None
    sort_order: int
    is_active: bool
    updated_at: datetime

    model_config = {"from_attributes": True}


class AdminAICallLogDetailOut(BaseModel):
    id: UUID
    user_id: Optional[str] = None
    user_full_name: Optional[str] = None
    user_email: Optional[str] = None
    user_phone: Optional[str] = None
    user_role: Optional[str] = None
    guest_session_id: Optional[str] = None
    client_ip: Optional[str] = None
    design_id: Optional[UUID] = None
    stage: str
    provider: str
    used_model: Optional[str] = None
    node_base_url: Optional[str] = None
    prompt_text: str
    response_text: Optional[str] = None
    response_json: Optional[Dict[str, Any]] = None
    input_token: Optional[int] = None
    output_token: Optional[int] = None
    latency_ms: Optional[float] = None
    status: str
    http_status: Optional[int] = None
    error_detail: Optional[str] = None
    created_at: datetime

    @field_serializer("created_at")
    def serialize_created_at(self, v: datetime) -> str:
        if v.tzinfo is None:
            v = v.replace(tzinfo=timezone.utc)
        return v.isoformat()

    model_config = {"from_attributes": True}


class PricingMaterialOut(BaseModel):
    id: UUID
    code: str
    name: str
    category: str
    unit: str
    unit_price: float
    coverage_rate: Optional[float] = None
    description: str
    sort_order: int
    is_active: bool
    owner_company_id: Optional[str] = None
    updated_at: datetime

    model_config = {"from_attributes": True}


class AdminPricingMaterialUpsertRequest(BaseModel):
    code: str = Field(min_length=2, max_length=100)
    name: str = Field(min_length=2, max_length=200)
    category: str = "paint"  # paint | construction | finishing | addon
    unit: str = "VNĐ/m²"
    unit_price: float = Field(ge=0)
    coverage_rate: Optional[float] = None
    description: str = ""
    owner_company_id: Optional[str] = None
    sort_order: int = 0
    is_active: bool = True


class AdminDesignOut(BaseModel):
    id: UUID
    name: str
    status: str
    is_public: bool
    current_version: int
    template_slug: Optional[str] = None
    specs_label: str = ""
    thumbnail_url: Optional[str] = None
    view_count: int = 0
    like_count: int = 0
    user_id: Optional[str] = None
    user_full_name: Optional[str] = None
    user_email: Optional[str] = None
    user_phone: Optional[str] = None
    user_role: Optional[str] = None
    guest_session_id: Optional[str] = None
    client_ip: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    @field_serializer("created_at", "updated_at")
    def serialize_dt(self, v: datetime) -> str:
        if v.tzinfo is None:
            v = v.replace(tzinfo=timezone.utc)
        return v.isoformat()


class AdminDesignUpdateRequest(BaseModel):
    name: Optional[str] = None
    status: Optional[str] = None
    is_public: Optional[bool] = None


class AdminStatsOut(BaseModel):
    total_users: int
    total_templates: int
    total_catalog_assets: int
    total_designs: int
    total_ai_calls: int
    failed_ai_calls: int
    total_input_tokens: int
    total_output_tokens: int
