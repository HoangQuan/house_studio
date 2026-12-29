import datetime
from pathlib import Path
import re
from typing import List, Optional
from uuid import UUID, uuid4
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.core.security import get_password_hash
from app.db.session import get_db
from app.models.ai_call_log import AICallLog
from app.models.catalog_asset import CatalogAsset
from app.models.company_project import ConstructionProject
from app.models.house_design import HouseDesign
from app.models.house_template import HouseTemplate
from app.models.pricing_material import PricingMaterial
from app.models.user import User
from app.schemas.admin import (
    AdminAICallLogDetailOut,
    AdminCatalogOut,
    AdminCatalogUpsertRequest,
    AdminDesignOut,
    AdminDesignUpdateRequest,
    AdminPricingMaterialUpsertRequest,
    AdminStatsOut,
    AdminTemplateOut,
    AdminTemplateUpsertRequest,
    AdminUserCreateRequest,
    AdminUserUpdateRequest,
    PricingMaterialOut,
    UserOut,
)

router = APIRouter(prefix="/admin", tags=["Admin Management"])
VALID_ROLES = {"ADMIN", "COMPANY_ADMIN", "USER"}
ALLOWED_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"}
ALLOWED_MODEL_EXTS = {".glb", ".gltf"}
MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_MODEL_BYTES = 25 * 1024 * 1024  # 25 MB
STATIC_UPLOADS_DIR = Path(__file__).resolve().parents[3] / "static" / "uploads"


@router.post("/upload-model")
async def admin_upload_3d_model(
    file: UploadFile = File(...),
    _admin: User = Depends(require_admin),
):
    """Upload file mô hình 3D thật (.glb / .gltf) cho vật phẩm nội thất từ trang Admin."""
    orig_name = file.filename or "model.glb"
    ext = Path(orig_name).suffix.lower()
    if ext not in ALLOWED_MODEL_EXTS:
        raise HTTPException(
            status_code=400,
            detail="Chỉ hỗ trợ file mô hình 3D định dạng .GLB hoặc .GLTF.",
        )

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="File mô hình 3D trống.")
    if len(data) > MAX_MODEL_BYTES:
        raise HTTPException(status_code=400, detail="Dung lượng file 3D vượt quá giới hạn 25 MB.")

    stem = re.sub(r"[^a-zA-Z0-9_-]+", "-", Path(orig_name).stem).strip("-").lower()[:40] or "model"
    filename = f"{stem}-{uuid4().hex[:8]}{ext}"

    target_dir = STATIC_UPLOADS_DIR / "models"
    target_dir.mkdir(parents=True, exist_ok=True)
    (target_dir / filename).write_bytes(data)

    return {
        "url": f"/static/uploads/models/{filename}",
        "filename": filename,
        "size": len(data),
    }


@router.post("/upload-image")
async def admin_upload_image(
    file: UploadFile = File(...),
    folder: str = Form("general"),
    _admin: User = Depends(require_admin),
):
    """Upload ảnh minh họa cho mẫu nhà hoặc vật phẩm từ trang Admin."""
    orig_name = file.filename or "image.png"
    ext = Path(orig_name).suffix.lower()
    if ext not in ALLOWED_IMAGE_EXTS:
        raise HTTPException(
            status_code=400,
            detail="Định dạng ảnh không hỗ trợ. Vui lòng chọn PNG, JPG, WEBP, GIF hoặc SVG.",
        )

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="File ảnh trống.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="Dung lượng ảnh vượt quá 10 MB.")

    safe_folder = folder if folder in {"templates", "catalog", "general"} else "general"
    stem = re.sub(r"[^a-zA-Z0-9_-]+", "-", Path(orig_name).stem).strip("-").lower()[:40] or "img"
    filename = f"{stem}-{uuid4().hex[:8]}{ext}"

    target_dir = STATIC_UPLOADS_DIR / safe_folder
    target_dir.mkdir(parents=True, exist_ok=True)
    (target_dir / filename).write_bytes(data)

    return {
        "url": f"/static/uploads/{safe_folder}/{filename}",
        "filename": filename,
        "size": len(data),
    }


@router.get("/stats", response_model=AdminStatsOut)
def get_admin_stats(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    total_users = db.query(func.count(User.id)).filter(User.deleted_at.is_(None)).scalar() or 0
    total_templates = db.query(func.count(HouseTemplate.id)).scalar() or 0
    total_catalog = db.query(func.count(CatalogAsset.id)).scalar() or 0
    total_designs = db.query(func.count(HouseDesign.id)).scalar() or 0
    total_ai = db.query(func.count(AICallLog.id)).scalar() or 0
    failed_ai = db.query(func.count(AICallLog.id)).filter(AICallLog.status == "failed").scalar() or 0
    in_tok = db.query(func.coalesce(func.sum(AICallLog.input_token), 0)).scalar() or 0
    out_tok = db.query(func.coalesce(func.sum(AICallLog.output_token), 0)).scalar() or 0
    return AdminStatsOut(
        total_users=total_users,
        total_templates=total_templates,
        total_catalog_assets=total_catalog,
        total_designs=total_designs,
        total_ai_calls=total_ai,
        failed_ai_calls=failed_ai,
        total_input_tokens=int(in_tok),
        total_output_tokens=int(out_tok),
    )


# ==================== TEMPLATES MANAGEMENT ====================
@router.get("/templates", response_model=List[AdminTemplateOut])
def admin_list_templates(
    q: Optional[str] = Query(default=None),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    query = db.query(HouseTemplate)
    if q and q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(or_(HouseTemplate.name.ilike(like), HouseTemplate.slug.ilike(like), HouseTemplate.tag.ilike(like)))
    return query.order_by(HouseTemplate.sort_order.asc(), HouseTemplate.created_at.desc()).all()


@router.post("/templates", response_model=AdminTemplateOut)
def admin_create_template(
    payload: AdminTemplateUpsertRequest,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    if db.query(HouseTemplate).filter(HouseTemplate.slug == payload.slug.strip()).first():
        raise HTTPException(status_code=400, detail="Slug mẫu nhà đã tồn tại.")
    row = HouseTemplate(**payload.model_dump())
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


@router.put("/templates/{template_id}", response_model=AdminTemplateOut)
def admin_update_template(
    template_id: UUID,
    payload: AdminTemplateUpsertRequest,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row = db.query(HouseTemplate).filter(HouseTemplate.id == template_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Không tìm thấy mẫu nhà.")
    for k, v in payload.model_dump().items():
        setattr(row, k, v)
    row.updated_at = datetime.datetime.utcnow()
    db.commit()
    db.refresh(row)
    return row


@router.delete("/templates/{template_id}")
def admin_delete_template(
    template_id: UUID,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row = db.query(HouseTemplate).filter(HouseTemplate.id == template_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Không tìm thấy mẫu nhà.")
    db.delete(row)
    db.commit()
    return {"ok": True}



_ALLOWED_FACADE_BASE_STYLES = {
    "modern-box",
    "tropical-curved",
    "arch-classic",
    "breeze-block",
    "neoclassical-columns",
    "indochine-louvers",
    "cantilever-box",
    "full-glass-luxury",
    "japanese-timber",
    "green-terrace",
}
_ALLOWED_FACADE_RAILINGS = {"glass", "iron", "baluster", "planter"}
_ALLOWED_FACADE_SHADINGS = {"none", "vertical-wood", "horizontal-slat", "breeze-block", "cnc-frame"}
_ALLOWED_FACADE_CLADDINGS = {"none", "stone", "wood", "dark-frame", "concrete"}
_ALLOWED_FACADE_COLUMNS = {"minimal", "classical", "framed"}


def _sanitize_catalog_metadata(meta: Optional[dict], asset_type: Optional[str] = None) -> dict:
    cleaned = dict(meta or {})
    for num_key in ("texture_repeat_m", "default_width", "default_depth", "default_height"):
        val = cleaned.get(num_key)
        if val is not None and isinstance(val, (int, float)):
            cleaned[num_key] = round(float(val), 2)
    if asset_type == "facade":
        bs = str(cleaned.get("base_style") or "modern-box").strip()
        cleaned["base_style"] = bs if bs in _ALLOWED_FACADE_BASE_STYLES else "modern-box"
        rl = str(cleaned.get("railing_style") or "glass").strip()
        cleaned["railing_style"] = rl if rl in _ALLOWED_FACADE_RAILINGS else "glass"
        sh = str(cleaned.get("shading_type") or "none").strip()
        cleaned["shading_type"] = sh if sh in _ALLOWED_FACADE_SHADINGS else "none"
        cl = str(cleaned.get("cladding_material") or "none").strip()
        cleaned["cladding_material"] = cl if cl in _ALLOWED_FACADE_CLADDINGS else "none"
        co = str(cleaned.get("column_style") or "minimal").strip()
        cleaned["column_style"] = co if co in _ALLOWED_FACADE_COLUMNS else "minimal"
        cleaned["has_led_trim"] = bool(cleaned.get("has_led_trim", False))
        cleaned["has_planter_box"] = bool(cleaned.get("has_planter_box", False))
        if cleaned.get("short_label") is not None:
            cleaned["short_label"] = str(cleaned["short_label"]).strip()[:32]
    return cleaned


# ==================== CATALOG ASSETS MANAGEMENT ====================
@router.get("/catalog", response_model=List[AdminCatalogOut])
def admin_list_catalog(
    asset_type: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    query = db.query(CatalogAsset)
    if asset_type and asset_type != "all":
        query = query.filter(CatalogAsset.asset_type == asset_type)
    if q and q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(or_(CatalogAsset.name.ilike(like), CatalogAsset.slug.ilike(like), CatalogAsset.kind.ilike(like)))
    rows = query.order_by(CatalogAsset.sort_order.asc(), CatalogAsset.created_at.desc()).all()
    for r in rows:
        if r.metadata_json:
            r.metadata_json = _sanitize_catalog_metadata(r.metadata_json, r.asset_type)
    return rows


@router.post("/catalog", response_model=AdminCatalogOut)
def admin_create_catalog_asset(
    payload: AdminCatalogUpsertRequest,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    if db.query(CatalogAsset).filter(CatalogAsset.slug == payload.slug.strip()).first():
        raise HTTPException(status_code=400, detail="Slug vật phẩm đã tồn tại.")
    data = payload.model_dump()
    data["metadata_json"] = _sanitize_catalog_metadata(data.get("metadata_json"), data.get("asset_type"))
    row = CatalogAsset(**data)
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


@router.put("/catalog/{asset_id}", response_model=AdminCatalogOut)
def admin_update_catalog_asset(
    asset_id: UUID,
    payload: AdminCatalogUpsertRequest,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row = db.query(CatalogAsset).filter(CatalogAsset.id == asset_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Không tìm thấy vật phẩm.")
    data = payload.model_dump()
    data["metadata_json"] = _sanitize_catalog_metadata(data.get("metadata_json"), data.get("asset_type"))
    for k, v in data.items():
        setattr(row, k, v)
    row.updated_at = datetime.datetime.utcnow()
    db.commit()
    db.refresh(row)
    return row


@router.delete("/catalog/{asset_id}")
def admin_delete_catalog_asset(
    asset_id: UUID,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row = db.query(CatalogAsset).filter(CatalogAsset.id == asset_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Không tìm thấy vật phẩm.")
    db.delete(row)
    db.commit()
    return {"ok": True}



# ==================== USERS MANAGEMENT ====================
@router.get("/users", response_model=List[UserOut])
def admin_list_users(
    role: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    query = db.query(User).filter(User.deleted_at.is_(None))
    if role and role != "all":
        query = query.filter(User.role == role)
    if q and q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(or_(User.full_name.ilike(like), User.email.ilike(like), User.username.ilike(like)))
    users = query.order_by(User.created_at.desc()).limit(200).all()
    if not users:
        return []

    user_id_strs = [str(u.id) for u in users]
    design_counts = {
        str(uid): int(cnt or 0)
        for uid, cnt in (
            db.query(HouseDesign.user_id, func.count(HouseDesign.id))
            .filter(HouseDesign.user_id.in_(user_id_strs))
            .group_by(HouseDesign.user_id)
            .all()
        )
        if uid
    }
    project_counts = {
        str(cid): int(cnt or 0)
        for cid, cnt in (
            db.query(ConstructionProject.owner_company_id, func.count(ConstructionProject.id))
            .filter(
                ConstructionProject.owner_company_id.in_(user_id_strs),
                ConstructionProject.deleted_at.is_(None),
            )
            .group_by(ConstructionProject.owner_company_id)
            .all()
        )
        if cid
    }

    out: List[UserOut] = []
    for u in users:
        uid_s = str(u.id)
        item = UserOut.model_validate(u)
        item.design_count = design_counts.get(uid_s, 0)
        item.project_count = project_counts.get(uid_s, 0)
        out.append(item)
    return out


@router.post("/users", response_model=UserOut)
def admin_create_user(
    payload: AdminUserCreateRequest,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    role = payload.role.upper()
    if role not in VALID_ROLES:
        raise HTTPException(status_code=400, detail="Role phải là ADMIN, COMPANY_ADMIN hoặc USER.")
    if role == "ADMIN" and admin.role != "ADMIN":
        raise HTTPException(status_code=403, detail="Chỉ Super ADMIN mới được tạo tài khoản ADMIN.")

    email = payload.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=400, detail="Email đã tồn tại.")

    user = User(
        role=role,
        full_name=payload.full_name.strip(),
        username=(payload.username or email.split("@")[0]).strip().lower(),
        email=email,
        password_hash=get_password_hash(payload.password),
        phone_number=payload.phone_number,
        company_name=payload.company_name,
        plan=payload.plan,
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


@router.patch("/users/{user_id}", response_model=UserOut)
def admin_update_user(
    user_id: UUID,
    payload: AdminUserUpdateRequest,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.id == user_id, User.deleted_at.is_(None)).first()
    if not user:
        raise HTTPException(status_code=404, detail="Không tìm thấy người dùng.")

    if payload.role is not None:
        role = payload.role.upper()
        if role not in VALID_ROLES:
            raise HTTPException(status_code=400, detail="Role không hợp lệ.")
        if role == "ADMIN" and admin.role != "ADMIN":
            raise HTTPException(status_code=403, detail="Chỉ Super ADMIN mới được cấp quyền ADMIN.")
        user.role = role

    if payload.full_name is not None and payload.full_name.strip():
        user.full_name = payload.full_name.strip()
    if payload.email is not None and payload.email.strip():
        new_email = payload.email.strip().lower()
        if new_email != user.email:
            if db.query(User).filter(User.email == new_email, User.id != user.id).first():
                raise HTTPException(status_code=400, detail="Email mới đã được tài khoản khác sử dụng.")
            user.email = new_email
    if payload.username is not None:
        new_un = payload.username.strip() or None
        if new_un and new_un != user.username:
            if db.query(User).filter(User.username == new_un, User.id != user.id).first():
                raise HTTPException(status_code=400, detail="Tên đăng nhập đã tồn tại.")
        user.username = new_un
    if payload.phone_number is not None:
        user.phone_number = payload.phone_number.strip() or None
    if payload.address is not None:
        user.address = payload.address.strip() or None
    if payload.company_name is not None:
        user.company_name = payload.company_name.strip() or None
    if payload.bio is not None:
        user.bio = payload.bio.strip() or None
    if payload.plan is not None:
        user.plan = payload.plan
    if payload.is_active is not None:
        if user.id == admin.id and not payload.is_active:
            raise HTTPException(status_code=400, detail="Không thể tự khóa chính tài khoản quản trị đang đăng nhập.")
        user.is_active = payload.is_active
    if payload.new_password and payload.new_password.strip():
        if len(payload.new_password.strip()) < 6:
            raise HTTPException(status_code=400, detail="Mật khẩu mới cần ít nhất 6 ký tự.")
        user.password_hash = get_password_hash(payload.new_password.strip())

    user.updated_at = datetime.datetime.utcnow()
    db.commit()
    db.refresh(user)
    return user


# ==================== AI CALL LOGS ====================
@router.get("/logs", response_model=List[AdminAICallLogDetailOut])
def admin_list_ai_logs(
    stage: Optional[str] = Query(default=None),
    provider: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    limit: int = Query(default=80, ge=1, le=300),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    query = db.query(AICallLog)
    if stage and stage != "all":
        query = query.filter(AICallLog.stage == stage)
    if provider and provider != "all":
        query = query.filter(AICallLog.provider == provider)
    if status_filter and status_filter != "all":
        query = query.filter(AICallLog.status == status_filter)
    rows = query.order_by(AICallLog.created_at.desc()).limit(limit).all()

    # Batch-resolve direct caller user info ONLY (never attribute a guest's AI call to the design's original owner!)
    user_uuids = set()
    for r in rows:
        if r.user_id:
            try:
                user_uuids.add(UUID(str(r.user_id)))
            except Exception:
                pass

    users_map: dict[str, User] = {}
    if user_uuids:
        for u in db.query(User).filter(User.id.in_(list(user_uuids))).all():
            users_map[str(u.id)] = u

    enriched: List[AdminAICallLogDetailOut] = []
    for r in rows:
        item = AdminAICallLogDetailOut.model_validate(r)
        uid_str = str(r.user_id) if r.user_id else None
        u = users_map.get(uid_str) if uid_str else None
        if u:
            item.user_id = str(u.id)
            item.user_full_name = u.full_name
            item.user_email = u.email
            item.user_phone = u.phone_number
            item.user_role = u.role
        enriched.append(item)

    return enriched


# ==================== PRICING & MATERIALS MANAGEMENT ====================
@router.get("/pricing", response_model=List[PricingMaterialOut])
def admin_list_pricing_materials(
    category: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    query = db.query(PricingMaterial).filter(PricingMaterial.category != "system")
    if category and category != "all":
        query = query.filter(PricingMaterial.category == category)
    if q and q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(or_(PricingMaterial.name.ilike(like), PricingMaterial.code.ilike(like)))
    return query.order_by(PricingMaterial.sort_order.asc(), PricingMaterial.created_at.asc()).all()


@router.post("/pricing", response_model=PricingMaterialOut)
def admin_create_pricing_material(
    payload: AdminPricingMaterialUpsertRequest,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    code = payload.code.strip()
    if db.query(PricingMaterial).filter(PricingMaterial.code == code).first():
        raise HTTPException(status_code=400, detail="Mã hạng mục đơn giá đã tồn tại.")
    data = payload.model_dump()
    data["code"] = code
    row = PricingMaterial(**data)
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


@router.put("/pricing/{item_id}", response_model=PricingMaterialOut)
def admin_update_pricing_material(
    item_id: UUID,
    payload: AdminPricingMaterialUpsertRequest,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row = db.query(PricingMaterial).filter(PricingMaterial.id == item_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Không tìm thấy hạng mục đơn giá.")
    for k, v in payload.model_dump().items():
        setattr(row, k, v.strip() if k == "code" and isinstance(v, str) else v)
    row.updated_at = datetime.datetime.utcnow()
    db.commit()
    db.refresh(row)
    return row


@router.delete("/pricing/{item_id}")
def admin_delete_pricing_material(
    item_id: UUID,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row = db.query(PricingMaterial).filter(PricingMaterial.id == item_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Không tìm thấy hạng mục đơn giá.")
    db.delete(row)
    db.commit()
    return {"ok": True}


class AdminAIQuotaUpdateRequest(BaseModel):
    daily_limit: int = Field(..., ge=-1, le=100000)


@router.get("/ai-quota")
def admin_get_ai_quota(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row = db.query(PricingMaterial).filter(PricingMaterial.code == "ai_daily_limit").first()
    limit_val = int(round(row.unit_price)) if row is not None else -1
    return {"daily_limit": limit_val}


@router.put("/ai-quota")
def admin_update_ai_quota(
    payload: AdminAIQuotaUpdateRequest,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row = db.query(PricingMaterial).filter(PricingMaterial.code == "ai_daily_limit").first()
    if row is None:
        row = PricingMaterial(
            code="ai_daily_limit",
            name="Giới hạn lượt gọi AI mỗi ngày (-1 = không giới hạn)",
            category="system",
            unit="lượt/ngày",
            unit_price=float(payload.daily_limit),
            description="Số lượt gọi AI Ngôi Nhà Số tối đa mỗi người dùng/ngày theo giờ Việt Nam (-1 = không giới hạn).",
            sort_order=999,
            is_active=True,
        )
        db.add(row)
    else:
        row.unit_price = float(payload.daily_limit)
        row.updated_at = datetime.datetime.utcnow()
    db.commit()
    db.refresh(row)
    return {"daily_limit": int(round(row.unit_price))}


# ==================== DESIGNS MANAGEMENT (USER & GUEST DESIGNS) ====================
@router.get("/designs", response_model=List[AdminDesignOut])
def admin_list_designs(
    q: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    visibility: Optional[str] = Query(default=None),
    limit: int = Query(default=120, ge=1, le=500),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    query = db.query(HouseDesign)
    if status_filter and status_filter != "all":
        query = query.filter(HouseDesign.status == status_filter)
    if visibility == "public":
        query = query.filter(HouseDesign.is_public.is_(True))
    elif visibility == "private":
        query = query.filter(HouseDesign.is_public.is_(False))
    if q and q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(
            or_(
                HouseDesign.name.ilike(like),
                HouseDesign.author_name.ilike(like),
                HouseDesign.template_slug.ilike(like),
                HouseDesign.guest_session_id.ilike(like),
                HouseDesign.client_ip.ilike(like),
            )
        )

    rows = query.order_by(HouseDesign.updated_at.desc()).limit(limit).all()

    user_uuids = set()
    for d in rows:
        if d.user_id:
            try:
                user_uuids.add(UUID(str(d.user_id)))
            except Exception:
                pass

    users_map: dict[str, User] = {}
    if user_uuids:
        for u in db.query(User).filter(User.id.in_(list(user_uuids))).all():
            users_map[str(u.id)] = u

    out: List[AdminDesignOut] = []
    for d in rows:
        cfg = d.config_json or {}
        specs = f"{cfg.get('landWidth', 5)}×{cfg.get('landDepth', 15)}m • {cfg.get('floors', 2)} tầng • {cfg.get('bedrooms', 3)} PN"
        u = users_map.get(str(d.user_id)) if d.user_id else None
        out.append(
            AdminDesignOut(
                id=d.id,
                name=d.name,
                status=d.status,
                is_public=bool(d.is_public),
                current_version=d.current_version or 1,
                template_slug=d.template_slug,
                specs_label=specs,
                thumbnail_url=d.thumbnail_url or d.composite_image_url,
                view_count=d.view_count or 0,
                like_count=d.like_count or 0,
                user_id=str(d.user_id) if d.user_id else None,
                user_full_name=(u.full_name if u else d.author_name),
                user_email=(u.email if u else None),
                user_phone=(u.phone_number if u else None),
                user_role=(u.role if u else None),
                guest_session_id=d.guest_session_id,
                client_ip=d.client_ip,
                created_at=d.created_at,
                updated_at=d.updated_at,
            )
        )
    return out


@router.patch("/designs/{design_id}")
def admin_update_design(
    design_id: UUID,
    payload: AdminDesignUpdateRequest,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row = db.query(HouseDesign).filter(HouseDesign.id == design_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Không tìm thấy thiết kế.")
    if payload.name is not None and payload.name.strip():
        row.name = payload.name.strip()
    if payload.status is not None and payload.status in {"draft", "saved", "published"}:
        row.status = payload.status
    if payload.is_public is not None:
        row.is_public = payload.is_public
    row.updated_at = datetime.datetime.utcnow()
    db.commit()
    return {"ok": True, "id": str(row.id), "is_public": bool(row.is_public), "status": row.status}


@router.delete("/designs/{design_id}")
def admin_delete_design(
    design_id: UUID,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row = db.query(HouseDesign).filter(HouseDesign.id == design_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Không tìm thấy thiết kế.")
    db.delete(row)
    db.commit()
    return {"ok": True}
