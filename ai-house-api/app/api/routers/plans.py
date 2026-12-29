import datetime
from typing import List, Optional
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_super_admin
from app.db.session import get_db
from app.models.plan import Plan, Subscription
from app.models.user import User
from app.schemas.company import (
    EffectivePermissionsOut,
    FeatureCatalogItemOut,
    PlanMatrixBundleOut,
    PlanOut,
    PlanUpsertRequest,
    QuotaCatalogItemOut,
    SubscriptionAssignRequest,
    SubscriptionOut,
)
from app.services.plan_service import (
    MASTER_FEATURE_CATALOG,
    MASTER_QUOTA_CATALOG,
    get_user_effective_permissions,
    seed_default_plans,
)

router = APIRouter(prefix="/plans", tags=["Plans & Feature Matrix (LMS-AI Standard)"])


def _serialize_plan(plan: Plan, sub_count: int = 0) -> PlanOut:
    return PlanOut(
        id=plan.id,
        code=plan.code,
        name=plan.name,
        description=plan.description or "",
        target_role=plan.target_role,
        billing_cycle=plan.billing_cycle,
        price=float(plan.price or 0.0),
        yearly_discount_percent=int(plan.yearly_discount_percent or 0),
        features=list(plan.features or []),
        quotas=dict(plan.quotas or {}),
        is_active=bool(plan.is_active),
        is_featured=bool(plan.is_featured),
        order_index=int(plan.order_index or 0),
        active_subscribers_count=int(sub_count),
        created_at=plan.created_at,
        updated_at=plan.updated_at,
    )


def _serialize_subscription(sub: Subscription) -> SubscriptionOut:
    plan = sub.plan
    user = sub.user
    base_features = set(plan.features or []) if plan else set()
    extra = set(sub.extra_features or [])
    blocked = set(sub.blocked_features or [])
    effective_features = sorted((base_features | extra) - blocked)

    effective_quotas = dict(plan.quotas or {}) if plan else {}
    if sub.custom_quotas:
        for k, v in sub.custom_quotas.items():
            if v is not None:
                effective_quotas[k] = v

    return SubscriptionOut(
        id=sub.id,
        user_id=sub.user_id,
        plan_id=sub.plan_id,
        plan_code=plan.code if plan else "",
        plan_name=plan.name if plan else "",
        target_role=plan.target_role if plan else "",
        status=sub.status,
        start_date=sub.start_date,
        end_date=sub.end_date,
        assigned_by=sub.assigned_by,
        admin_note=sub.admin_note,
        extra_features=list(sub.extra_features or []),
        blocked_features=list(sub.blocked_features or []),
        custom_quotas=dict(sub.custom_quotas or {}),
        user_name=user.full_name if user else "",
        user_email=user.email if user else "",
        user_role=user.role if user else "",
        user_company_name=user.company_name if user else None,
        effective_features=effective_features,
        effective_quotas=effective_quotas,
        created_at=sub.created_at,
        updated_at=sub.updated_at,
    )


@router.get("/me/permissions", response_model=EffectivePermissionsOut)
def get_my_permissions(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Trả về gói hiệu lực, danh sách tính năng được mở, hạn mức (quotas) & số lượng đã dùng (usage)."""
    perms = get_user_effective_permissions(db, current_user)
    return EffectivePermissionsOut(**perms)


@router.get("/admin/matrix", response_model=PlanMatrixBundleOut)
def admin_get_plan_matrix(
    target_role: Optional[str] = Query(default=None),
    _super_admin: User = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    """Trả về toàn bộ Ma trận Tính năng, Danh mục Quota, Danh sách Gói & Danh sách Gán gói (chỉ ADMIN tổng)."""
    seed_default_plans(db)

    q_plans = db.query(Plan).filter(Plan.deleted_at.is_(None))
    if target_role and target_role != "all":
        q_plans = q_plans.filter(Plan.target_role == target_role)
    plans = q_plans.order_by(Plan.order_index.asc(), Plan.created_at.asc()).all()

    sub_counts_rows = (
        db.query(Subscription.plan_id, func.count(Subscription.id))
        .filter(Subscription.status == "ACTIVE", Subscription.deleted_at.is_(None))
        .group_by(Subscription.plan_id)
        .all()
    )
    sub_count_map = {row[0]: int(row[1]) for row in sub_counts_rows}

    subs = (
        db.query(Subscription)
        .filter(Subscription.deleted_at.is_(None))
        .order_by(Subscription.updated_at.desc())
        .all()
    )

    return PlanMatrixBundleOut(
        feature_catalog=[FeatureCatalogItemOut(**f) for f in MASTER_FEATURE_CATALOG],
        quota_catalog=[QuotaCatalogItemOut(**q) for q in MASTER_QUOTA_CATALOG],
        plans=[_serialize_plan(p, sub_count_map.get(p.id, 0)) for p in plans],
        subscriptions=[_serialize_subscription(s) for s in subs],
    )


@router.post("/admin", response_model=PlanOut)
def admin_create_plan(
    payload: PlanUpsertRequest,
    _super_admin: User = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    code = payload.code.strip().upper().replace(" ", "_")
    if db.query(Plan).filter(Plan.code == code).first():
        raise HTTPException(status_code=400, detail=f'Mã gói "{code}" đã tồn tại.')

    plan = Plan(
        code=code,
        name=payload.name.strip(),
        description=payload.description.strip(),
        target_role=payload.target_role if payload.target_role in ("USER", "COMPANY_ADMIN") else "COMPANY_ADMIN",
        billing_cycle=payload.billing_cycle if payload.billing_cycle in ("MONTHLY", "YEARLY", "LIFETIME") else "MONTHLY",
        price=payload.price,
        yearly_discount_percent=payload.yearly_discount_percent,
        features=list(dict.fromkeys(payload.features or [])),
        quotas=dict(payload.quotas or {}),
        is_active=payload.is_active,
        is_featured=payload.is_featured,
        order_index=payload.order_index,
        created_at=datetime.datetime.utcnow(),
        updated_at=datetime.datetime.utcnow(),
    )
    db.add(plan)
    db.commit()
    db.refresh(plan)
    return _serialize_plan(plan, 0)


@router.put("/admin/{plan_id}", response_model=PlanOut)
def admin_update_plan(
    plan_id: UUID,
    payload: PlanUpsertRequest,
    _super_admin: User = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    plan = db.query(Plan).filter(Plan.id == plan_id, Plan.deleted_at.is_(None)).first()
    if not plan:
        raise HTTPException(status_code=404, detail="Không tìm thấy gói dịch vụ.")

    next_code = payload.code.strip().upper().replace(" ", "_")
    if next_code != plan.code:
        if db.query(Plan).filter(Plan.code == next_code, Plan.id != plan.id).first():
            raise HTTPException(status_code=400, detail=f'Mã gói "{next_code}" đã được sử dụng.')
        plan.code = next_code

    plan.name = payload.name.strip()
    plan.description = payload.description.strip()
    if payload.target_role in ("USER", "COMPANY_ADMIN"):
        plan.target_role = payload.target_role
    if payload.billing_cycle in ("MONTHLY", "YEARLY", "LIFETIME"):
        plan.billing_cycle = payload.billing_cycle
    plan.price = payload.price
    plan.yearly_discount_percent = payload.yearly_discount_percent
    plan.features = list(dict.fromkeys(payload.features or []))
    plan.quotas = dict(payload.quotas or {})
    plan.is_active = payload.is_active
    plan.is_featured = payload.is_featured
    plan.order_index = payload.order_index
    plan.updated_at = datetime.datetime.utcnow()

    db.commit()
    db.refresh(plan)
    sub_count = (
        db.query(func.count(Subscription.id))
        .filter(Subscription.plan_id == plan.id, Subscription.status == "ACTIVE", Subscription.deleted_at.is_(None))
        .scalar()
        or 0
    )
    return _serialize_plan(plan, int(sub_count))


@router.delete("/admin/{plan_id}")
def admin_delete_plan(
    plan_id: UUID,
    _super_admin: User = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    plan = db.query(Plan).filter(Plan.id == plan_id, Plan.deleted_at.is_(None)).first()
    if not plan:
        raise HTTPException(status_code=404, detail="Không tìm thấy gói dịch vụ.")
    active_cnt = (
        db.query(func.count(Subscription.id))
        .filter(Subscription.plan_id == plan.id, Subscription.status == "ACTIVE", Subscription.deleted_at.is_(None))
        .scalar()
        or 0
    )
    if active_cnt > 0:
        raise HTTPException(
            status_code=400,
            detail=f"Không thể xóa gói đang có {active_cnt} tài khoản sử dụng. Hãy chuyển họ sang gói khác hoặc tắt trạng thái kích hoạt.",
        )
    plan.deleted_at = datetime.datetime.utcnow()
    plan.is_active = False
    db.commit()
    return {"ok": True}


@router.post("/admin/subscriptions", response_model=SubscriptionOut)
def admin_assign_subscription(
    payload: SubscriptionAssignRequest,
    _super_admin: User = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    """Gán gói hoặc cập nhật đặc quyền (extra_features, blocked_features, custom_quotas) cho 1 User / Company Admin."""
    user = db.query(User).filter(User.id == payload.user_id, User.deleted_at.is_(None)).first()
    if not user:
        raise HTTPException(status_code=404, detail="Không tìm thấy tài khoản người dùng.")
    plan = db.query(Plan).filter(Plan.id == payload.plan_id, Plan.deleted_at.is_(None)).first()
    if not plan:
        raise HTTPException(status_code=404, detail="Không tìm thấy gói dịch vụ.")

    now = datetime.datetime.utcnow()
    computed_end = payload.end_date
    if computed_end is None and payload.duration_months and payload.duration_months > 0:
        computed_end = now + datetime.timedelta(days=30 * payload.duration_months)

    # Nếu user đang có subscription ACTIVE cũ -> cập nhật trực tiếp bản ghi đó (hoặc tạo mới nếu chưa có)
    existing = (
        db.query(Subscription)
        .filter(
            Subscription.user_id == user.id,
            Subscription.status == "ACTIVE",
            Subscription.deleted_at.is_(None),
        )
        .first()
    )

    if existing:
        existing.plan_id = plan.id
        existing.status = payload.status if payload.status in ("ACTIVE", "GRACE_PERIOD", "EXPIRED", "CANCELLED") else "ACTIVE"
        existing.end_date = computed_end
        existing.assigned_by = "ADMIN_MANUAL"
        existing.admin_note = payload.admin_note
        existing.extra_features = list(dict.fromkeys(payload.extra_features or []))
        existing.blocked_features = list(dict.fromkeys(payload.blocked_features or []))
        existing.custom_quotas = dict(payload.custom_quotas or {})
        existing.updated_at = now
        sub = existing
    else:
        sub = Subscription(
            user_id=user.id,
            plan_id=plan.id,
            status=payload.status if payload.status in ("ACTIVE", "GRACE_PERIOD", "EXPIRED", "CANCELLED") else "ACTIVE",
            start_date=now,
            end_date=computed_end,
            assigned_by="ADMIN_MANUAL",
            admin_note=payload.admin_note,
            extra_features=list(dict.fromkeys(payload.extra_features or [])),
            blocked_features=list(dict.fromkeys(payload.blocked_features or [])),
            custom_quotas=dict(payload.custom_quotas or {}),
            created_at=now,
            updated_at=now,
        )
        db.add(sub)

    # Đồng bộ nhãn user.plan cho tương thích với hệ thống cũ ('pro' | 'free')
    user.plan = "pro" if ("PRO" in plan.code.upper() or "ENTERPRISE" in plan.code.upper()) else "free"
    user.updated_at = now

    db.commit()
    db.refresh(sub)
    return _serialize_subscription(sub)


@router.delete("/admin/subscriptions/{sub_id}")
def admin_cancel_subscription(
    sub_id: UUID,
    _super_admin: User = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    sub = db.query(Subscription).filter(Subscription.id == sub_id, Subscription.deleted_at.is_(None)).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Không tìm thấy gói đã gán.")
    sub.status = "CANCELLED"
    sub.deleted_at = datetime.datetime.utcnow()
    db.commit()
    return {"ok": True}
