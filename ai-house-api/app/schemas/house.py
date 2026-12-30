from datetime import datetime
from typing import Any, Dict, List, Optional
from uuid import UUID
from pydantic import BaseModel, Field, model_validator


# ==================== TEMPLATES ====================
class HouseTemplateOut(BaseModel):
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

    model_config = {"from_attributes": True}


class CatalogAssetOut(BaseModel):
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

    model_config = {"from_attributes": True}


# ==================== DESIGNS & REVISIONS (DRAFTS) ====================
class DesignChatMessageIn(BaseModel):
    id: Optional[str] = Field(default=None, max_length=80)
    role: str = Field(default="user")  # user | assistant
    content: str = ""
    imageUrl: Optional[str] = None
    appliedChanges: Optional[List[str]] = None
    timestamp: Optional[int] = None


class DesignChatMessageOut(BaseModel):
    id: str
    role: str
    content: str
    imageUrl: Optional[str] = None
    appliedChanges: Optional[List[str]] = None
    timestamp: int = 0

    model_config = {"from_attributes": True}

    @model_validator(mode="before")
    @classmethod
    def _coerce_orm_message(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if "id" in data and data["id"] is not None and not isinstance(data["id"], str):
                data = {**data, "id": str(data["id"])}
            if "timestamp" not in data or data["timestamp"] is None:
                ts = data.get("timestamp_ms")
                if ts is None and data.get("created_at") is not None:
                    ts = int(data["created_at"].timestamp() * 1000)
                data = {**data, "timestamp": int(ts or 0)}
            return data
        # SQLAlchemy ORM DesignChatMessage object
        if hasattr(data, "design_id") and hasattr(data, "role"):
            ts_ms = getattr(data, "timestamp_ms", None)
            if ts_ms is None:
                ca = getattr(data, "created_at", None)
                ts_ms = int(ca.timestamp() * 1000) if ca is not None else 0
            raw_changes = getattr(data, "applied_changes", None)
            return {
                "id": str(getattr(data, "client_msg_id", None) or getattr(data, "id", "")),
                "role": getattr(data, "role", "user") or "user",
                "content": getattr(data, "content", "") or "",
                "imageUrl": getattr(data, "image_url", None),
                "appliedChanges": list(raw_changes) if raw_changes else None,
                "timestamp": int(ts_ms or 0),
            }
        return data


class HouseDesignUpsertRequest(BaseModel):
    design_id: Optional[UUID] = None
    user_id: Optional[str] = None
    guest_session_id: Optional[str] = None
    template_slug: Optional[str] = None
    name: str = Field(default="Thiết kế nhà mới", max_length=255)
    author_name: Optional[str] = None
    status: str = Field(default="draft")  # draft | saved | published
    is_public: Optional[bool] = None
    source: str = Field(default="manual")  # manual | autosave_draft | ai_init | ai_chat | template
    revision_note: Optional[str] = None
    config_json: Dict[str, Any]
    concept_json: Optional[Dict[str, Any]] = None
    land_photo_url: Optional[str] = None
    composite_image_url: Optional[str] = None
    composite_gallery: Optional[List[Dict[str, Any]]] = None
    thumbnail_url: Optional[str] = None
    chat_messages: Optional[List[DesignChatMessageIn]] = None
    create_revision: bool = True


class HouseRevisionOut(BaseModel):
    id: UUID
    design_id: UUID
    version: int
    source: str
    note: Optional[str] = None
    config_json: Dict[str, Any]
    concept_json: Optional[Dict[str, Any]] = None
    thumbnail_url: Optional[str] = None
    created_at: datetime

    model_config = {"from_attributes": True}


class HouseDesignOut(BaseModel):
    id: UUID
    user_id: Optional[str] = None
    guest_session_id: Optional[str] = None
    template_slug: Optional[str] = None
    name: str
    author_name: Optional[str] = None
    status: str
    is_public: bool = False
    current_version: int
    config_json: Dict[str, Any]
    concept_json: Optional[Dict[str, Any]] = None
    land_photo_url: Optional[str] = None
    composite_image_url: Optional[str] = None
    composite_gallery: List[Dict[str, Any]] = []
    thumbnail_url: Optional[str] = None
    view_count: int = 0
    like_count: int = 0
    chat_messages: List[DesignChatMessageOut] = []
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class DesignCommentCreateRequest(BaseModel):
    content: str = Field(min_length=1, max_length=2000)


class DesignCommentOut(BaseModel):
    id: UUID
    design_key: str
    user_id: UUID
    author_name: str
    content: str
    created_at: datetime

    model_config = {"from_attributes": True}


class DesignEngagementOut(BaseModel):
    design_key: str
    view_count: int
    like_count: int
    liked_by_me: bool
    comments: List[DesignCommentOut]


# ==================== AI ENDPOINTS ====================
class AIAnalyzeRequest(BaseModel):
    prompt: str
    config_json: Dict[str, Any]
    land_photo_url: Optional[str] = None
    design_id: Optional[UUID] = None
    user_id: Optional[str] = None
    guest_session_id: Optional[str] = None


class AIChatRequest(BaseModel):
    prompt: str
    user_message: str
    config_json: Dict[str, Any]
    design_id: Optional[UUID] = None
    user_id: Optional[str] = None
    guest_session_id: Optional[str] = None


class AICompositeRequest(BaseModel):
    prompt: str
    land_photo_url: str
    house_snapshot_url: Optional[str] = None
    pre_composite_url: Optional[str] = None
    design_id: Optional[UUID] = None
    user_id: Optional[str] = None
    guest_session_id: Optional[str] = None


class AIJsonResponse(BaseModel):
    ok: bool
    provider: str
    used_model: Optional[str] = None
    parsed_json: Optional[Dict[str, Any]] = None
    raw_text: Optional[str] = None
    log_id: Optional[UUID] = None
    error_notice: Optional[str] = None


class AICompositeResponse(BaseModel):
    ok: bool
    provider: str
    used_model: Optional[str] = None
    image_url: Optional[str] = None
    log_id: Optional[UUID] = None
    error_notice: Optional[str] = None


class AICallLogOut(BaseModel):
    id: UUID
    design_id: Optional[UUID] = None
    stage: str
    provider: str
    used_model: Optional[str] = None
    node_base_url: Optional[str] = None
    input_token: Optional[int] = None
    output_token: Optional[int] = None
    latency_ms: Optional[float] = None
    status: str
    http_status: Optional[int] = None
    error_detail: Optional[str] = None
    created_at: datetime

    model_config = {"from_attributes": True}
