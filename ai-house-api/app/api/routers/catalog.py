from typing import List, Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.catalog_asset import CatalogAsset
from app.models.pricing_material import PricingMaterial
from app.schemas.admin import PricingMaterialOut
from app.schemas.house import CatalogAssetOut

router = APIRouter(prefix="/catalog", tags=["Catalog Assets (Furniture, Stairs, Wall Art, Materials)"])


@router.get("/pricing", response_model=List[PricingMaterialOut])
def list_public_pricing_materials(
    company_id: Optional[str] = Query(default=None, description="Lọc thêm đơn giá riêng của công ty (multi-tenant Company Admin)"),
    db: Session = Depends(get_db),
):
    """Trả về danh sách đơn giá vật liệu & định mức sơn đang bật để Frontend tính dự toán theo ID / mã đơn giá."""
    q = db.query(PricingMaterial).filter(
        PricingMaterial.is_active.is_(True),
        PricingMaterial.category != "system",
    )
    if company_id and company_id.strip():
        cid = company_id.strip()
        q = q.filter(
            or_(
                PricingMaterial.owner_company_id.is_(None),
                PricingMaterial.owner_company_id == "",
                PricingMaterial.owner_company_id == cid,
            )
        )
        rows = q.order_by(PricingMaterial.sort_order.asc(), PricingMaterial.created_at.asc()).all()
        # Ưu tiên đơn giá riêng của công ty khi trùng `code` với đơn giá hệ thống
        by_code = {}
        for r in rows:
            prev = by_code.get(r.code)
            if prev is None or (r.owner_company_id == cid):
                by_code[r.code] = r
        return list(by_code.values())
    else:
        q = q.filter(or_(PricingMaterial.owner_company_id.is_(None), PricingMaterial.owner_company_id == ""))
        return q.order_by(PricingMaterial.sort_order.asc(), PricingMaterial.created_at.asc()).all()


@router.get("", response_model=List[CatalogAssetOut])
def list_catalog_assets(
    asset_type: Optional[str] = Query(default=None, description="furniture | wall_art | staircase | wallpaper | floor_tile | ceiling | roof | tum | facade"),
    category: Optional[str] = Query(default=None, description="bathroom | bedroom | structure | living | finish | exterior | door | material"),
    company_id: Optional[str] = Query(default=None, description="Lọc thêm vật phẩm riêng của công ty (multi-tenant Company Admin)"),
    db: Session = Depends(get_db),
):
    q = db.query(CatalogAsset).filter(CatalogAsset.is_active.is_(True))
    is_global = or_(CatalogAsset.owner_company_id.is_(None), CatalogAsset.owner_company_id == "")
    cid = company_id.strip() if (company_id and company_id.strip()) else None
    if cid:
        q = q.filter(or_(is_global, CatalogAsset.owner_company_id == cid))
    else:
        q = q.filter(is_global)
    if asset_type and asset_type != "all":
        q = q.filter(CatalogAsset.asset_type == asset_type)
    if category and category != "all":
        q = q.filter(CatalogAsset.category == category)

    rows = q.order_by(CatalogAsset.sort_order.asc(), CatalogAsset.created_at.asc()).all()
    if not cid:
        return rows

    # Khi có company_id: nếu công ty đã tùy chỉnh (override_slug) một vật phẩm chuẩn,
    # ưu tiên trả đúng bản công ty đã chỉnh và tránh hiển thị trùng 2 lần.
    company_override_by_slug = {}
    company_custom_new = []
    system_rows = []
    for r in rows:
        if r.owner_company_id == cid:
            ov_slug = (r.metadata_json or {}).get("override_slug") if isinstance(r.metadata_json, dict) else None
            if ov_slug and isinstance(ov_slug, str):
                company_override_by_slug[ov_slug.strip()] = r
            else:
                company_custom_new.append(r)
        else:
            system_rows.append(r)

    merged = []
    used_override_slugs = set()
    for s in system_rows:
        if s.slug in company_override_by_slug:
            merged.append(company_override_by_slug[s.slug])
            used_override_slugs.add(s.slug)
        else:
            merged.append(s)

    # Thêm các bản override không khớp slug nào (nếu có) và toàn bộ vật phẩm mới của công ty lên đầu/cuối rõ ràng
    for ov_slug, r in company_override_by_slug.items():
        if ov_slug not in used_override_slugs:
            merged.append(r)
    merged.extend(company_custom_new)
    return merged
