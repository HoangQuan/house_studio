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
        q = q.filter(
            or_(
                PricingMaterial.owner_company_id.is_(None),
                PricingMaterial.owner_company_id == company_id.strip(),
            )
        )
    else:
        q = q.filter(PricingMaterial.owner_company_id.is_(None))
    return q.order_by(PricingMaterial.sort_order.asc(), PricingMaterial.created_at.asc()).all()


@router.get("", response_model=List[CatalogAssetOut])
def list_catalog_assets(
    asset_type: Optional[str] = Query(default=None, description="furniture | wall_art | staircase | wallpaper | floor_tile | ceiling | roof | facade"),
    category: Optional[str] = Query(default=None, description="bathroom | bedroom | structure | living | finish | exterior"),
    company_id: Optional[str] = Query(default=None, description="Lọc thêm vật phẩm riêng của công ty (multi-tenant Company Admin)"),
    db: Session = Depends(get_db),
):
    q = db.query(CatalogAsset).filter(CatalogAsset.is_active.is_(True))
    if company_id and company_id.strip():
        q = q.filter(
            or_(
                CatalogAsset.owner_company_id.is_(None),
                CatalogAsset.owner_company_id == company_id.strip(),
            )
        )
    else:
        q = q.filter(CatalogAsset.owner_company_id.is_(None))
    if asset_type and asset_type != "all":
        q = q.filter(CatalogAsset.asset_type == asset_type)
    if category and category != "all":
        q = q.filter(CatalogAsset.category == category)
    return q.order_by(CatalogAsset.sort_order.asc(), CatalogAsset.created_at.asc()).all()
