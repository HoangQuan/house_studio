from typing import List, Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.house_template import HouseTemplate
from app.schemas.house import HouseTemplateOut

router = APIRouter(prefix="/templates", tags=["House Templates"])


@router.get("", response_model=List[HouseTemplateOut])
def list_templates(
    category: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    q = db.query(HouseTemplate).filter(HouseTemplate.is_active.is_(True))
    if category and category != "all":
        q = q.filter(HouseTemplate.category == category)
    return q.order_by(HouseTemplate.sort_order.asc(), HouseTemplate.created_at.asc()).all()
