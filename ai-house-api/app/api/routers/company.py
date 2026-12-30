import datetime
from pathlib import Path
import re
import secrets
from typing import Any, Dict, List, Optional
from uuid import UUID, uuid4
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from sqlalchemy import func, or_
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_current_user, require_company_or_admin
from app.db.session import get_db
from app.models.catalog_asset import CatalogAsset
from app.models.company_project import (
    ConstructionProject,
    MyContact,
    ProjectMilestone,
    ProjectSupplier,
    ProjectTransaction,
    ProjectVariation,
)
from app.models.house_design import HouseDesign
from app.models.pricing_material import PricingMaterial
from app.models.user import User
from app.schemas.company import (
    ClientPaymentRowOut,
    ClientProjectCardOut,
    ClientProjectProgressOut,
    CompanyCatalogAssetUpsertRequest,
    CompanyCatalogListOut,
    CompanyDashboardOut,
    CompanyPricingListOut,
    CompanyPricingUpsertRequest,
    ConstructionProjectCreateRequest,
    ConstructionProjectDetailOut,
    ConstructionProjectSummaryOut,
    ConstructionProjectUpdateRequest,
    EffectivePermissionsOut,
    MyContactOut,
    MyContactUpsertRequest,
    ProjectFinanceSummaryOut,
    ProjectMilestoneOut,
    ProjectMilestoneReorderRequest,
    ProjectMilestoneUpsertRequest,
    ProjectSupplierInput,
    ProjectSupplierOut,
    ProjectTransactionOut,
    ProjectTransactionUpsertRequest,
    ProjectVariationOut,
    ProjectVariationUpsertRequest,
    UserSearchCandidateOut,
)
from app.services.milestone_templates import build_default_milestones
from app.services.plan_service import (
    get_user_effective_permissions,
    require_feature,
    require_quota,
)

router = APIRouter(prefix="/company", tags=["Company Admin Construction Management"])
COMPANY_UPLOADS_DIR = Path(__file__).resolve().parents[3] / "static" / "uploads" / "company"
ALLOWED_COMPANY_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif"}
MAX_COMPANY_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB


def _owner_scope(user: User) -> str:
    return str(user.id)


def _assert_company_access(user: User, owner_company_id: str) -> None:
    if user.role == "ADMIN":
        return
    if owner_company_id != str(user.id):
        raise HTTPException(status_code=403, detail="Bạn không có quyền truy cập dữ liệu của công ty khác.")


def _serialize_contact(contact: MyContact, project_count: int = 0) -> MyContactOut:
    linked = contact.linked_user
    return MyContactOut(
        id=contact.id,
        owner_company_id=contact.owner_company_id,
        contact_type=contact.contact_type,
        contact_role=contact.contact_role,
        user_id=contact.user_id,
        linked_user_email=linked.email if linked else None,
        linked_user_name=linked.full_name if linked else None,
        full_name=contact.full_name,
        phone_number=contact.phone_number,
        email=contact.email,
        address=contact.address,
        avatar_url=contact.avatar_url or (linked.avatar_url if linked else None),
        company_name=contact.company_name,
        specialty=contact.specialty,
        tax_code=contact.tax_code,
        notes=contact.notes or "",
        project_count=project_count,
        created_at=contact.created_at,
        updated_at=contact.updated_at,
    )


def _serialize_supplier(link: ProjectSupplier) -> ProjectSupplierOut:
    c = link.contact
    return ProjectSupplierOut(
        id=link.id,
        project_id=link.project_id,
        contact_id=link.contact_id,
        contact_name=c.full_name if c else "",
        contact_phone=c.phone_number if c else None,
        contact_role=c.contact_role if c else "supplier",
        company_name=c.company_name if c else None,
        specialty=c.specialty if c else None,
        supply_scope=link.supply_scope or (c.specialty if c else "") or "",
        notes=link.notes or "",
    )


def _serialize_milestone(
    m: ProjectMilestone,
    today: datetime.date,
    contract_value: float = 0.0,
    collected_by_milestone: Optional[Dict[UUID, float]] = None,
) -> ProjectMilestoneOut:
    is_delayed = False
    delay_days = 0
    if m.planned_date:
        if m.status == "completed" and m.actual_date:
            delay_days = (m.actual_date - m.planned_date).days
            is_delayed = delay_days > 0
        elif m.status not in ("completed", "skipped") and today > m.planned_date:
            delay_days = (today - m.planned_date).days
            is_delayed = True

    pay_pct = float(m.payment_trigger_percent or 0.0)
    expected_amt = round(float(contract_value or 0.0) * pay_pct / 100.0) if pay_pct > 0 else 0.0
    collected_amt = float((collected_by_milestone or {}).get(m.id, 0.0))

    if pay_pct <= 0 and collected_amt <= 0:
        resolved_pay_status = "none"
        remaining_amt = 0.0
    else:
        if expected_amt > 0:
            remaining_amt = max(0.0, expected_amt - collected_amt)
            if collected_amt >= expected_amt - 1.0:
                resolved_pay_status = "paid"
            elif collected_amt > 0:
                resolved_pay_status = "partial"
            else:
                resolved_pay_status = m.payment_status if m.payment_status in ("paid", "partial", "unpaid") else "unpaid"
        else:
            remaining_amt = 0.0
            if collected_amt > 0:
                resolved_pay_status = "paid"
            else:
                resolved_pay_status = m.payment_status if m.payment_status in ("paid", "partial", "unpaid") else "unpaid"

    return ProjectMilestoneOut(
        id=m.id,
        project_id=m.project_id,
        phase=m.phase,
        code=m.code,
        title=m.title,
        description=m.description or "",
        planned_date=m.planned_date,
        actual_date=m.actual_date,
        status=m.status,
        is_delayed=is_delayed,
        delay_days=delay_days,
        weight_percent=float(m.weight_percent or 0.0),
        payment_trigger_percent=m.payment_trigger_percent,
        payment_status=resolved_pay_status,
        expected_payment_amount=expected_amt,
        collected_amount=collected_amt,
        remaining_payment_amount=remaining_amt,
        sort_order=int(m.sort_order or 0),
        is_custom=bool(m.is_custom),
        evidence_photos=list(m.evidence_photos or []),
        notes=m.notes or "",
    )


def _serialize_transaction(tx: ProjectTransaction) -> ProjectTransactionOut:
    cp_name = tx.counterparty_name
    if not cp_name and tx.counterparty_contact:
        cp_name = tx.counterparty_contact.full_name
    return ProjectTransactionOut(
        id=tx.id,
        project_id=tx.project_id,
        tx_type=tx.tx_type,
        category=tx.category,
        title=tx.title,
        amount=float(tx.amount or 0.0),
        tx_date=tx.tx_date,
        status=tx.status,
        payment_method=tx.payment_method,
        milestone_id=tx.milestone_id,
        milestone_title=tx.milestone.title if tx.milestone else None,
        counterparty_contact_id=tx.counterparty_contact_id,
        counterparty_name=cp_name,
        receipt_url=tx.receipt_url,
        notes=tx.notes or "",
        created_at=tx.created_at,
    )


def _serialize_variation(v: ProjectVariation) -> ProjectVariationOut:
    return ProjectVariationOut(
        id=v.id,
        project_id=v.project_id,
        title=v.title,
        description=v.description or "",
        variation_type=v.variation_type,
        amount=float(v.amount or 0.0),
        status=v.status,
        recorded_date=v.recorded_date,
        approved_date=v.approved_date,
        evidence_url=v.evidence_url,
        notes=v.notes or "",
        created_at=v.created_at,
    )


def _compute_finance_summary(project: ConstructionProject) -> ProjectFinanceSummaryOut:
    income_paid = 0.0
    income_planned = 0.0
    variation_income_paid = 0.0
    expense_paid = 0.0
    expense_planned = 0.0
    expense_by_cat: Dict[str, float] = {}

    for tx in project.transactions or []:
        amt = float(tx.amount or 0.0)
        if tx.tx_type == "income":
            if tx.status == "paid":
                income_paid += amt
                if tx.category == "variation_income":
                    variation_income_paid += amt
            else:
                income_planned += amt
        else:
            if tx.status == "paid":
                expense_paid += amt
                expense_by_cat[tx.category] = expense_by_cat.get(tx.category, 0.0) + amt
            else:
                expense_planned += amt

    approved_var_net = 0.0
    pending_var_cnt = 0
    for v in project.variations or []:
        if v.status == "approved":
            signed = float(v.amount or 0.0) if v.variation_type == "addition" else -float(v.amount or 0.0)
            approved_var_net += signed
        elif v.status == "pending":
            pending_var_cnt += 1

    contract_val = float(project.contract_value or 0.0)
    adjusted_contract = max(0.0, contract_val + approved_var_net)
    est_cost = float(project.estimated_cost or 0.0)
    receivable = max(0.0, adjusted_contract - income_paid) if adjusted_contract > 0 else income_planned
    variation_remaining = max(0.0, approved_var_net - variation_income_paid)
    budget_used_pct = round((expense_paid / est_cost) * 100.0, 1) if est_cost > 0 else 0.0

    return ProjectFinanceSummaryOut(
        contract_value=contract_val,
        approved_variation_net=approved_var_net,
        adjusted_contract_value=adjusted_contract,
        pending_variation_count=pending_var_cnt,
        variation_income_paid=variation_income_paid,
        variation_remaining=variation_remaining,
        estimated_cost=est_cost,
        total_income_paid=income_paid,
        total_income_planned=income_planned,
        total_expense_paid=expense_paid,
        total_expense_planned=expense_planned,
        net_cashflow=income_paid - expense_paid,
        customer_receivable=receivable,
        budget_used_percent=budget_used_pct,
        expense_by_category=expense_by_cat,
    )


def _serialize_project_summary(
    project: ConstructionProject,
    today: datetime.date,
    owner_name_map: Optional[Dict[str, str]] = None,
) -> ConstructionProjectSummaryOut:
    active_ms = [m for m in (project.milestones or []) if m.status != "skipped"]
    total_weight = sum(float(m.weight_percent or 0.0) for m in active_ms)
    done_ms = [m for m in active_ms if m.status == "completed"]
    if total_weight > 0:
        done_weight = sum(float(m.weight_percent or 0.0) for m in done_ms)
        progress_pct = round((done_weight / total_weight) * 100.0, 1)
    elif active_ms:
        progress_pct = round((len(done_ms) / len(active_ms)) * 100.0, 1)
    else:
        progress_pct = 0.0

    delayed_cnt = 0
    next_ms: Optional[ProjectMilestone] = None
    for m in active_ms:
        if m.status != "completed":
            if m.planned_date and today > m.planned_date:
                delayed_cnt += 1
            if next_ms is None:
                next_ms = m

    cust = project.customer_contact
    dsn = project.design
    thumb = project.thumbnail_url or (dsn.thumbnail_url if dsn else None) or (dsn.composite_image_url if dsn else None)

    return ConstructionProjectSummaryOut(
        id=project.id,
        code=project.code,
        owner_company_id=project.owner_company_id,
        owner_company_name=(owner_name_map or {}).get(project.owner_company_id),
        name=project.name,
        customer_contact_id=project.customer_contact_id,
        customer_name=cust.full_name if cust else None,
        customer_phone=cust.phone_number if cust else None,
        customer_type=cust.contact_type if cust else None,
        design_id=project.design_id,
        design_name=dsn.name if dsn else None,
        design_url=project.design_url or (f"/design/{project.design_id}" if project.design_id else None),
        site_address=project.site_address,
        land_area_m2=project.land_area_m2,
        total_floor_area_m2=project.total_floor_area_m2,
        floors=int(project.floors or 2),
        contract_type=project.contract_type,
        status=project.status,
        start_date=project.start_date,
        expected_end_date=project.expected_end_date,
        actual_end_date=project.actual_end_date,
        contract_value=float(project.contract_value or 0.0),
        estimated_cost=float(project.estimated_cost or 0.0),
        site_manager_name=project.site_manager_name,
        site_manager_phone=project.site_manager_phone,
        thumbnail_url=thumb,
        notes=project.notes or "",
        client_share_token=project.client_share_token,
        progress_percent=progress_pct,
        milestones_completed=len(done_ms),
        milestones_total=len(active_ms),
        delayed_milestones_count=delayed_cnt,
        next_milestone_title=next_ms.title if next_ms else None,
        next_milestone_date=next_ms.planned_date if next_ms else None,
        suppliers_count=len(project.suppliers or []),
        finance=_compute_finance_summary(project),
        created_at=project.created_at,
        updated_at=project.updated_at,
    )


def _resolve_design_link(
    db: Session,
    design_id: Optional[UUID],
    design_url: Optional[str],
) -> tuple[Optional[UUID], Optional[str]]:
    """Tự động nhận diện link /design/<uuid> để gắn luôn design_id (nếu có trong DB), đồng thời giữ nguyên link bất kỳ."""
    clean_url = (design_url or "").strip() or None
    resolved_id = design_id
    if clean_url and not resolved_id:
        m = re.search(
            r"/design/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})",
            clean_url,
        )
        if m:
            try:
                cand = UUID(m.group(1))
                if db.query(HouseDesign.id).filter(HouseDesign.id == cand).first():
                    resolved_id = cand
            except Exception:
                pass
    if resolved_id and not clean_url:
        clean_url = f"/design/{resolved_id}"
    return resolved_id, clean_url


def _generate_project_code(db: Session, owner_company_id: str) -> str:
    year = datetime.date.today().year
    cnt = (
        db.query(func.count(ConstructionProject.id))
        .filter(ConstructionProject.owner_company_id == owner_company_id)
        .scalar()
        or 0
    )
    return f"CT-{year}-{cnt + 1:03d}"


def _sync_project_suppliers(
    db: Session,
    project: ConstructionProject,
    supplier_inputs: List[ProjectSupplierInput],
    current_user: User,
) -> None:
    db.query(ProjectSupplier).filter(ProjectSupplier.project_id == project.id).delete()
    seen_ids = set()
    for item in supplier_inputs:
        if item.contact_id in seen_ids:
            continue
        contact = (
            db.query(MyContact)
            .filter(MyContact.id == item.contact_id, MyContact.deleted_at.is_(None))
            .first()
        )
        if not contact:
            continue
        _assert_company_access(current_user, contact.owner_company_id)
        seen_ids.add(item.contact_id)
        db.add(
            ProjectSupplier(
                project_id=project.id,
                contact_id=contact.id,
                supply_scope=(item.supply_scope or contact.specialty or "").strip(),
                notes=(item.notes or "").strip(),
            )
        )


# ==================== 1. DASHBOARD OVERVIEW ====================

@router.get("/dashboard", response_model=CompanyDashboardOut)
def get_company_dashboard(
    company_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    today = datetime.date.today()
    perms = get_user_effective_permissions(db, current_user)
    target_owner = (
        company_id.strip()
        if (current_user.role == "ADMIN" and company_id and company_id.strip())
        else (None if current_user.role == "ADMIN" and company_id == "all" else _owner_scope(current_user))
    )

    q_proj = (
        db.query(ConstructionProject)
        .options(
            joinedload(ConstructionProject.milestones),
            joinedload(ConstructionProject.transactions),
            joinedload(ConstructionProject.variations),
        )
        .filter(ConstructionProject.deleted_at.is_(None))
    )
    q_contacts = db.query(MyContact).filter(MyContact.deleted_at.is_(None))
    if target_owner is not None:
        q_proj = q_proj.filter(ConstructionProject.owner_company_id == target_owner)
        q_contacts = q_contacts.filter(MyContact.owner_company_id == target_owner)

    projects = q_proj.all()
    contacts = q_contacts.all()

    total_income = 0.0
    total_expense = 0.0
    total_receivable = 0.0
    delayed_total = 0
    upcoming: List[Dict[str, Any]] = []

    for p in projects:
        fin = _compute_finance_summary(p)
        total_income += fin.total_income_paid
        total_expense += fin.total_expense_paid
        total_receivable += fin.customer_receivable

        for m in p.milestones or []:
            if m.status in ("completed", "skipped") or not m.planned_date:
                continue
            days_left = (m.planned_date - today).days
            if days_left < 0:
                delayed_total += 1
            if days_left <= 14:
                upcoming.append(
                    {
                        "milestone_id": str(m.id),
                        "project_id": str(p.id),
                        "project_name": p.name,
                        "project_code": p.code,
                        "title": m.title,
                        "phase": m.phase,
                        "planned_date": m.planned_date.isoformat(),
                        "days_left": days_left,
                        "is_delayed": days_left < 0,
                        "payment_trigger_percent": m.payment_trigger_percent,
                    }
                )

    upcoming.sort(key=lambda x: x["planned_date"])

    return CompanyDashboardOut(
        total_projects=len(projects),
        active_projects=sum(1 for p in projects if p.status in ("planning", "in_progress")),
        completed_projects=sum(1 for p in projects if p.status in ("completed", "warranty")),
        total_contacts=len(contacts),
        total_suppliers=sum(1 for c in contacts if c.contact_role in ("supplier", "subcontractor")),
        total_income_paid=total_income,
        total_expense_paid=total_expense,
        net_cashflow=total_income - total_expense,
        total_receivable=total_receivable,
        delayed_milestones_total=delayed_total,
        upcoming_milestones=upcoming[:12],
        permissions=EffectivePermissionsOut(**perms),
    )


# ==================== 2. MY CONTACTS (KHÁCH HÀNG / NHÀ CUNG CẤP / ĐỘI THỢ) ====================

@router.get("/contacts", response_model=List[MyContactOut])
def list_my_contacts(
    role: str = Query(default="all"),
    q: str = Query(default=""),
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    query = (
        db.query(MyContact)
        .options(joinedload(MyContact.linked_user))
        .filter(MyContact.deleted_at.is_(None))
    )
    if current_user.role != "ADMIN":
        query = query.filter(MyContact.owner_company_id == _owner_scope(current_user))
    if role and role != "all":
        query = query.filter(MyContact.contact_role == role)
    if q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(
            or_(
                MyContact.full_name.ilike(like),
                MyContact.phone_number.ilike(like),
                MyContact.email.ilike(like),
                MyContact.company_name.ilike(like),
                MyContact.specialty.ilike(like),
            )
        )

    rows = query.order_by(MyContact.created_at.desc()).all()

    # Count projects linked as customer or supplier
    cust_counts = dict(
        db.query(ConstructionProject.customer_contact_id, func.count(ConstructionProject.id))
        .filter(ConstructionProject.deleted_at.is_(None), ConstructionProject.customer_contact_id.isnot(None))
        .group_by(ConstructionProject.customer_contact_id)
        .all()
    )
    sup_counts = dict(
        db.query(ProjectSupplier.contact_id, func.count(ProjectSupplier.id))
        .group_by(ProjectSupplier.contact_id)
        .all()
    )

    return [
        _serialize_contact(c, int(cust_counts.get(c.id, 0)) + int(sup_counts.get(c.id, 0)))
        for c in rows
    ]


@router.get("/contacts/search-users", response_model=List[UserSearchCandidateOut])
def search_registered_users_for_contact(
    q: str = Query(default="", min_length=1),
    _admin: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    """Tìm tài khoản User có sẵn trên Ngôi Nhà Số để liên kết vào my_contacts.user_id."""
    like = f"%{q.strip()}%"
    users = (
        db.query(User)
        .filter(
            User.deleted_at.is_(None),
            User.is_active.is_(True),
            User.role == "USER",
            or_(
                User.full_name.ilike(like),
                User.email.ilike(like),
                User.phone_number.ilike(like),
            ),
        )
        .order_by(User.created_at.desc())
        .limit(12)
        .all()
    )
    return [
        UserSearchCandidateOut(
            id=u.id,
            full_name=u.full_name,
            email=u.email,
            phone_number=u.phone_number,
            address=u.address,
            avatar_url=u.avatar_url,
            role=u.role,
        )
        for u in users
    ]


@router.post("/contacts", response_model=MyContactOut)
def create_my_contact(
    payload: MyContactUpsertRequest,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    require_feature(db, current_user, "my_contacts_crm", "Quản lý Danh bạ Khách hàng & Nhà cung cấp")
    require_quota(db, current_user, "max_contacts", "liên hệ trong danh bạ")

    linked_user: Optional[User] = None
    if payload.user_id:
        linked_user = db.query(User).filter(User.id == payload.user_id, User.deleted_at.is_(None)).first()
        if not linked_user:
            raise HTTPException(status_code=404, detail="Không tìm thấy tài khoản User để liên kết.")

    contact_type = "linked_user" if linked_user else "guest"
    contact_role = payload.contact_role if payload.contact_role in ("customer", "supplier", "subcontractor") else "customer"

    contact = MyContact(
        owner_company_id=_owner_scope(current_user),
        contact_type=contact_type,
        contact_role=contact_role,
        user_id=linked_user.id if linked_user else None,
        full_name=payload.full_name.strip(),
        phone_number=(payload.phone_number or (linked_user.phone_number if linked_user else None)),
        email=(payload.email or (linked_user.email if linked_user else None)),
        address=(payload.address or (linked_user.address if linked_user else None)),
        avatar_url=(payload.avatar_url or (linked_user.avatar_url if linked_user else None)),
        company_name=payload.company_name.strip() if payload.company_name else None,
        specialty=payload.specialty.strip() if payload.specialty else None,
        tax_code=payload.tax_code.strip() if payload.tax_code else None,
        notes=(payload.notes or "").strip(),
    )
    db.add(contact)
    db.commit()
    db.refresh(contact)
    return _serialize_contact(contact, 0)


@router.put("/contacts/{contact_id}", response_model=MyContactOut)
def update_my_contact(
    contact_id: UUID,
    payload: MyContactUpsertRequest,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    contact = db.query(MyContact).filter(MyContact.id == contact_id, MyContact.deleted_at.is_(None)).first()
    if not contact:
        raise HTTPException(status_code=404, detail="Không tìm thấy liên hệ.")
    _assert_company_access(current_user, contact.owner_company_id)

    linked_user: Optional[User] = None
    if payload.user_id:
        linked_user = db.query(User).filter(User.id == payload.user_id, User.deleted_at.is_(None)).first()
        if not linked_user:
            raise HTTPException(status_code=404, detail="Không tìm thấy tài khoản User để liên kết.")

    contact.contact_type = "linked_user" if linked_user else "guest"
    contact.user_id = linked_user.id if linked_user else None
    if payload.contact_role in ("customer", "supplier", "subcontractor"):
        contact.contact_role = payload.contact_role
    contact.full_name = payload.full_name.strip()
    contact.phone_number = payload.phone_number
    contact.email = payload.email
    contact.address = payload.address
    contact.avatar_url = payload.avatar_url
    contact.company_name = payload.company_name.strip() if payload.company_name else None
    contact.specialty = payload.specialty.strip() if payload.specialty else None
    contact.tax_code = payload.tax_code.strip() if payload.tax_code else None
    contact.notes = (payload.notes or "").strip()
    contact.updated_at = datetime.datetime.utcnow()

    db.commit()
    db.refresh(contact)
    return _serialize_contact(contact, 0)


@router.delete("/contacts/{contact_id}")
def delete_my_contact(
    contact_id: UUID,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    contact = db.query(MyContact).filter(MyContact.id == contact_id, MyContact.deleted_at.is_(None)).first()
    if not contact:
        raise HTTPException(status_code=404, detail="Không tìm thấy liên hệ.")
    _assert_company_access(current_user, contact.owner_company_id)
    contact.deleted_at = datetime.datetime.utcnow()
    contact.is_active = False
    db.commit()
    return {"ok": True}


# ==================== 3. SAVED 3D DESIGNS PICKER ====================

def _load_company_pricing_map(db: Session, owner_id: str) -> Dict[str, float]:
    """Tải bảng đơn giá hiệu lực của công ty (ưu tiên giá công ty, fallback giá chuẩn hệ thống)."""
    pricing_rows = (
        db.query(PricingMaterial)
        .filter(
            PricingMaterial.is_active.is_(True),
            PricingMaterial.category != "system",
            or_(
                PricingMaterial.owner_company_id.is_(None),
                PricingMaterial.owner_company_id == "",
                PricingMaterial.owner_company_id == owner_id,
            ),
        )
        .all()
    )
    price_by_code: Dict[str, float] = {}
    for pr in pricing_rows:
        if pr.code not in price_by_code or pr.owner_company_id == owner_id:
            price_by_code[pr.code] = float(pr.unit_price or 0.0)
    return price_by_code


def _serialize_design_picker_item(d: HouseDesign, price_by_code: Dict[str, float]) -> Dict[str, Any]:
    turnkey_min = price_by_code.get("build_turnkey_min_m2") or 5800000.0
    turnkey_max = price_by_code.get("build_turnkey_max_m2") or 6800000.0
    turnkey_mid = (turnkey_min + turnkey_max) / 2.0
    rough_m2 = round(turnkey_min * 0.62)
    factor_extra = price_by_code.get("build_foundation_roof_factor") or 0.75
    addon_elevator = price_by_code.get("addon_elevator") or 420000000.0
    addon_solar = price_by_code.get("addon_solar_panels") or 120000000.0
    addon_pool = price_by_code.get("addon_pool") or 220000000.0

    cfg = d.config_json or {}
    w = float(cfg.get("landWidth") or 5)
    dep = float(cfg.get("landDepth") or 16)
    fl = int(cfg.get("floors") or 2)
    front_setback = float(cfg.get("frontSetback") or 0)
    back_setback = float(cfg.get("backSetback") or 0)
    build_depth = max(3.0, dep - front_setback - back_setback)
    footprint = round(w * build_depth, 1)
    has_tum = bool(cfg.get("hasTum"))
    has_mez = bool(cfg.get("hasMezzanine"))
    has_base = bool(cfg.get("hasBasement"))
    total_floor_m2 = round(
        footprint * (fl + (0.45 if has_tum else 0.0) + (0.55 if has_mez else 0.0) + (1.0 if has_base else 0.0)),
        1,
    )
    billed_m2 = total_floor_m2 + footprint * factor_extra
    addons_total = 0.0
    if cfg.get("hasElevator"):
        addons_total += addon_elevator
    if cfg.get("hasSolarPanels"):
        addons_total += addon_solar
    if cfg.get("hasPool"):
        addons_total += addon_pool

    est_turnkey = round((billed_m2 * turnkey_mid + addons_total) / 1000000.0) * 1000000.0
    est_rough = round((billed_m2 * rough_m2) / 1000000.0) * 1000000.0
    est_finishing = max(0.0, round((est_turnkey - est_rough) / 1000000.0) * 1000000.0)
    suggested_months = max(3, min(14, 3 + fl + (1 if has_base else 0)))

    return {
        "id": str(d.id),
        "name": d.name,
        "floors": fl,
        "land_width": w,
        "land_depth": dep,
        "land_area_m2": round(w * dep, 1),
        "total_floor_area_m2": total_floor_m2,
        "estimated_turnkey_vnd": est_turnkey,
        "estimated_rough_vnd": est_rough,
        "estimated_finishing_vnd": est_finishing,
        "suggested_months": suggested_months,
        "thumbnail_url": d.thumbnail_url or d.composite_image_url,
        "updated_at": d.updated_at.isoformat() if d.updated_at else None,
    }


@router.get("/designs-picker")
def list_designs_for_project_picker(
    q: str = Query(default=""),
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    """Danh sách bản thiết kế 3D kèm diện tích sàn & dự toán tự tính theo đơn giá hiệu lực của Công ty."""
    owner_id = _owner_scope(current_user)
    # Cô lập dữ liệu tuyệt đối: CHỈ hiển thị bản thiết kế đã lưu thuộc chính tài khoản hiện tại (khớp 100% với hạn mức Thiết kế X/Y)
    query = db.query(HouseDesign).filter(
        HouseDesign.user_id == owner_id,
        HouseDesign.status != "draft",
    )
    if q.strip():
        query = query.filter(HouseDesign.name.ilike(f"%{q.strip()}%"))
    rows = query.order_by(HouseDesign.updated_at.desc()).limit(30).all()

    price_by_code = _load_company_pricing_map(db, owner_id)
    return [_serialize_design_picker_item(d, price_by_code) for d in rows]


@router.get("/designs-picker/resolve")
def resolve_design_for_project_picker(
    url_or_id: str = Query(..., min_length=1),
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    """Nhận diện link /design/<uuid> (hoặc UUID) thuộc hệ thống để tự động điền thông số & dự toán."""
    owner_id = _owner_scope(current_user)
    raw = (url_or_id or "").strip()
    m = re.search(r"/design/([0-9a-fA-F-]{36})", raw)
    candidate_str = m.group(1) if m else raw
    try:
        uid = UUID(candidate_str)
    except Exception:
        return {"found": False, "item": None}

    d = (
        db.query(HouseDesign)
        .filter(
            HouseDesign.id == uid,
            or_(
                HouseDesign.user_id == owner_id,
                HouseDesign.is_public.is_(True),
            ),
        )
        .first()
    )
    if not d:
        return {"found": False, "item": None}

    price_by_code = _load_company_pricing_map(db, owner_id)
    return {"found": True, "item": _serialize_design_picker_item(d, price_by_code)}


# ==================== 4. CONSTRUCTION PROJECTS ====================

@router.get("/projects", response_model=List[ConstructionProjectSummaryOut])
def list_projects(
    status_filter: str = Query(default="all"),
    q: str = Query(default=""),
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    today = datetime.date.today()
    query = (
        db.query(ConstructionProject)
        .options(
            joinedload(ConstructionProject.customer_contact),
            joinedload(ConstructionProject.design),
            joinedload(ConstructionProject.suppliers),
            joinedload(ConstructionProject.milestones),
            joinedload(ConstructionProject.transactions),
            joinedload(ConstructionProject.variations),
        )
        .filter(ConstructionProject.deleted_at.is_(None))
    )
    if current_user.role != "ADMIN":
        query = query.filter(ConstructionProject.owner_company_id == _owner_scope(current_user))
    if status_filter and status_filter != "all":
        query = query.filter(ConstructionProject.status == status_filter)
    if q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(
            or_(
                ConstructionProject.name.ilike(like),
                ConstructionProject.code.ilike(like),
                ConstructionProject.site_address.ilike(like),
            )
        )

    projects = query.order_by(ConstructionProject.created_at.desc()).all()

    owner_ids = list({p.owner_company_id for p in projects})
    owner_name_map: Dict[str, str] = {}
    if owner_ids:
        for u in db.query(User).filter(User.id.in_(owner_ids)).all():
            owner_name_map[str(u.id)] = u.company_name or u.full_name

    return [_serialize_project_summary(p, today, owner_name_map) for p in projects]


@router.get("/projects/{project_id}", response_model=ConstructionProjectDetailOut)
def get_project_detail(
    project_id: UUID,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    today = datetime.date.today()
    project = (
        db.query(ConstructionProject)
        .options(
            joinedload(ConstructionProject.customer_contact).joinedload(MyContact.linked_user),
            joinedload(ConstructionProject.design),
            joinedload(ConstructionProject.suppliers).joinedload(ProjectSupplier.contact),
            joinedload(ConstructionProject.milestones),
            joinedload(ConstructionProject.transactions).joinedload(ProjectTransaction.milestone),
            joinedload(ConstructionProject.transactions).joinedload(ProjectTransaction.counterparty_contact),
            joinedload(ConstructionProject.variations),
        )
        .filter(ConstructionProject.id == project_id, ConstructionProject.deleted_at.is_(None))
        .first()
    )
    if not project:
        raise HTTPException(status_code=404, detail="Không tìm thấy công trình.")
    _assert_company_access(current_user, project.owner_company_id)

    if not project.client_share_token:
        project.client_share_token = secrets.token_urlsafe(16)
        db.commit()

    summary = _serialize_project_summary(project, today)
    collected_by_ms: Dict[UUID, float] = {}
    for t in project.transactions or []:
        if t.tx_type == "income" and t.status == "paid" and t.milestone_id:
            collected_by_ms[t.milestone_id] = collected_by_ms.get(t.milestone_id, 0.0) + float(t.amount or 0.0)

    return ConstructionProjectDetailOut(
        **summary.model_dump(),
        customer=_serialize_contact(project.customer_contact) if project.customer_contact else None,
        suppliers=[_serialize_supplier(s) for s in (project.suppliers or [])],
        milestones=[
            _serialize_milestone(m, today, float(project.contract_value or 0.0), collected_by_ms)
            for m in (project.milestones or [])
        ],
        transactions=[_serialize_transaction(t) for t in (project.transactions or [])],
        variations=[_serialize_variation(v) for v in (project.variations or [])],
    )


@router.post("/projects", response_model=ConstructionProjectDetailOut)
def create_project(
    payload: ConstructionProjectCreateRequest,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    require_feature(db, current_user, "project_management", "Tạo & Quản lý Công trình")
    require_quota(db, current_user, "max_projects", "công trình thi công")

    if payload.expected_end_date < payload.start_date:
        raise HTTPException(status_code=400, detail="Ngày hoàn thiện dự kiến không được nhỏ hơn ngày bắt đầu.")

    owner_id = _owner_scope(current_user)
    if payload.customer_contact_id:
        cust = (
            db.query(MyContact)
            .filter(MyContact.id == payload.customer_contact_id, MyContact.deleted_at.is_(None))
            .first()
        )
        if not cust:
            raise HTTPException(status_code=404, detail="Không tìm thấy khách hàng đã chọn.")
        _assert_company_access(current_user, cust.owner_company_id)

    resolved_design_id, resolved_design_url = _resolve_design_link(db, payload.design_id, payload.design_url)

    project = ConstructionProject(
        code=_generate_project_code(db, owner_id),
        owner_company_id=owner_id,
        name=payload.name.strip(),
        customer_contact_id=payload.customer_contact_id,
        design_id=resolved_design_id,
        design_url=resolved_design_url,
        site_address=payload.site_address.strip() if payload.site_address else None,
        land_area_m2=payload.land_area_m2,
        total_floor_area_m2=payload.total_floor_area_m2,
        floors=payload.floors,
        contract_type=payload.contract_type if payload.contract_type in ("turnkey", "rough_only", "interior", "renovation") else "turnkey",
        status=payload.status if payload.status in ("planning", "in_progress", "paused", "completed", "warranty", "cancelled") else "in_progress",
        start_date=payload.start_date,
        expected_end_date=payload.expected_end_date,
        actual_end_date=payload.actual_end_date,
        contract_value=payload.contract_value,
        estimated_cost=payload.estimated_cost,
        site_manager_name=payload.site_manager_name.strip() if payload.site_manager_name else None,
        site_manager_phone=payload.site_manager_phone.strip() if payload.site_manager_phone else None,
        thumbnail_url=payload.thumbnail_url,
        notes=(payload.notes or "").strip(),
        client_share_token=secrets.token_urlsafe(16),
    )
    db.add(project)
    db.flush()

    if payload.suppliers:
        _sync_project_suppliers(db, project, payload.suppliers, current_user)

    if payload.auto_generate_milestones:
        default_ms = build_default_milestones(
            project_id=project.id,
            start_date=project.start_date,
            expected_end_date=project.expected_end_date,
            floors=project.floors,
            contract_type=project.contract_type,
            selected_codes=payload.selected_milestone_codes,
        )
        for m in default_ms:
            db.add(m)

    db.commit()
    return get_project_detail(project.id, current_user=current_user, db=db)


@router.put("/projects/{project_id}", response_model=ConstructionProjectDetailOut)
def update_project(
    project_id: UUID,
    payload: ConstructionProjectUpdateRequest,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    project = (
        db.query(ConstructionProject)
        .filter(ConstructionProject.id == project_id, ConstructionProject.deleted_at.is_(None))
        .first()
    )
    if not project:
        raise HTTPException(status_code=404, detail="Không tìm thấy công trình.")
    _assert_company_access(current_user, project.owner_company_id)

    data = payload.model_dump(exclude_unset=True)
    suppliers_in = data.pop("suppliers", None)

    if "design_id" in data or "design_url" in data:
        next_did = data.get("design_id", project.design_id)
        next_durl = data.get("design_url", project.design_url)
        # Nếu người dùng xóa trắng design_url và không truyền design_id mới thì gỡ luôn liên kết cũ
        if "design_url" in data and not (data.get("design_url") or "").strip() and "design_id" not in data:
            next_did = None
        resolved_did, resolved_durl = _resolve_design_link(db, next_did, next_durl)
        data["design_id"] = resolved_did
        data["design_url"] = resolved_durl

    for k, v in data.items():
        if hasattr(project, k):
            setattr(project, k, v.strip() if isinstance(v, str) else v)

    if project.expected_end_date < project.start_date:
        raise HTTPException(status_code=400, detail="Ngày hoàn thiện dự kiến không được nhỏ hơn ngày bắt đầu.")

    if suppliers_in is not None:
        parsed_suppliers = [ProjectSupplierInput(**s) if isinstance(s, dict) else s for s in suppliers_in]
        _sync_project_suppliers(db, project, parsed_suppliers, current_user)

    project.updated_at = datetime.datetime.utcnow()
    db.commit()
    return get_project_detail(project.id, current_user=current_user, db=db)


@router.delete("/projects/{project_id}")
def delete_project(
    project_id: UUID,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    project = (
        db.query(ConstructionProject)
        .filter(ConstructionProject.id == project_id, ConstructionProject.deleted_at.is_(None))
        .first()
    )
    if not project:
        raise HTTPException(status_code=404, detail="Không tìm thấy công trình.")
    _assert_company_access(current_user, project.owner_company_id)
    project.deleted_at = datetime.datetime.utcnow()
    db.commit()
    return {"ok": True}


# ==================== 5. PROJECT SUPPLIERS ====================

@router.post("/projects/{project_id}/suppliers", response_model=ProjectSupplierOut)
def add_project_supplier(
    project_id: UUID,
    payload: ProjectSupplierInput,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    project = (
        db.query(ConstructionProject)
        .filter(ConstructionProject.id == project_id, ConstructionProject.deleted_at.is_(None))
        .first()
    )
    if not project:
        raise HTTPException(status_code=404, detail="Không tìm thấy công trình.")
    _assert_company_access(current_user, project.owner_company_id)

    contact = db.query(MyContact).filter(MyContact.id == payload.contact_id, MyContact.deleted_at.is_(None)).first()
    if not contact:
        raise HTTPException(status_code=404, detail="Không tìm thấy nhà cung cấp.")
    _assert_company_access(current_user, contact.owner_company_id)

    existing = (
        db.query(ProjectSupplier)
        .filter(ProjectSupplier.project_id == project.id, ProjectSupplier.contact_id == contact.id)
        .first()
    )
    if existing:
        existing.supply_scope = (payload.supply_scope or contact.specialty or existing.supply_scope or "").strip()
        existing.notes = (payload.notes or "").strip()
        db.commit()
        db.refresh(existing)
        return _serialize_supplier(existing)

    link = ProjectSupplier(
        project_id=project.id,
        contact_id=contact.id,
        supply_scope=(payload.supply_scope or contact.specialty or "").strip(),
        notes=(payload.notes or "").strip(),
    )
    db.add(link)
    db.commit()
    db.refresh(link)
    return _serialize_supplier(link)


@router.delete("/projects/{project_id}/suppliers/{link_id}")
def remove_project_supplier(
    project_id: UUID,
    link_id: UUID,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    project = (
        db.query(ConstructionProject)
        .filter(ConstructionProject.id == project_id, ConstructionProject.deleted_at.is_(None))
        .first()
    )
    if not project:
        raise HTTPException(status_code=404, detail="Không tìm thấy công trình.")
    _assert_company_access(current_user, project.owner_company_id)

    link = (
        db.query(ProjectSupplier)
        .filter(ProjectSupplier.id == link_id, ProjectSupplier.project_id == project.id)
        .first()
    )
    if not link:
        raise HTTPException(status_code=404, detail="Không tìm thấy liên kết nhà cung cấp.")
    db.delete(link)
    db.commit()
    return {"ok": True}


# ==================== 6. PROJECT MILESTONES (TIMELINE) ====================

@router.post("/projects/{project_id}/milestones", response_model=ProjectMilestoneOut)
def create_project_milestone(
    project_id: UUID,
    payload: ProjectMilestoneUpsertRequest,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    project = (
        db.query(ConstructionProject)
        .filter(ConstructionProject.id == project_id, ConstructionProject.deleted_at.is_(None))
        .first()
    )
    if not project:
        raise HTTPException(status_code=404, detail="Không tìm thấy công trình.")
    _assert_company_access(current_user, project.owner_company_id)

    max_order = (
        db.query(func.max(ProjectMilestone.sort_order))
        .filter(ProjectMilestone.project_id == project.id)
        .scalar()
        or 0
    )
    m = ProjectMilestone(
        project_id=project.id,
        phase=payload.phase,
        code=payload.code or "custom",
        title=payload.title.strip(),
        description=(payload.description or "").strip(),
        planned_date=payload.planned_date,
        actual_date=payload.actual_date,
        status=payload.status,
        weight_percent=payload.weight_percent,
        payment_trigger_percent=payload.payment_trigger_percent,
        payment_status=payload.payment_status if payload.payment_status in ("unpaid", "partial", "paid") else "unpaid",
        sort_order=payload.sort_order if payload.sort_order is not None else int(max_order) + 10,
        is_custom=True,
        notes=(payload.notes or "").strip(),
    )
    db.add(m)
    db.commit()
    db.refresh(m)
    return _serialize_milestone(m, datetime.date.today(), float(project.contract_value or 0.0), {})


@router.put("/projects/{project_id}/milestones/reorder", response_model=List[ProjectMilestoneOut])
def reorder_project_milestones(
    project_id: UUID,
    payload: ProjectMilestoneReorderRequest,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    """Cập nhật thứ tự sắp xếp các mốc thi công sau khi kéo thả hoặc di chuyển lên/xuống."""
    project = (
        db.query(ConstructionProject)
        .options(
            joinedload(ConstructionProject.milestones),
            joinedload(ConstructionProject.transactions),
        )
        .filter(ConstructionProject.id == project_id, ConstructionProject.deleted_at.is_(None))
        .first()
    )
    if not project:
        raise HTTPException(status_code=404, detail="Không tìm thấy công trình.")
    _assert_company_access(current_user, project.owner_company_id)

    ms_by_id = {m.id: m for m in (project.milestones or [])}
    ordered: List[ProjectMilestone] = []
    seen = set()
    for mid in payload.milestone_ids:
        if mid in ms_by_id and mid not in seen:
            ordered.append(ms_by_id[mid])
            seen.add(mid)
    # Giữ nguyên các mốc còn lại (nếu có) ở phía cuối để không bao giờ mất dữ liệu
    for m in project.milestones or []:
        if m.id not in seen:
            ordered.append(m)

    now = datetime.datetime.utcnow()
    for idx, m in enumerate(ordered, start=1):
        m.sort_order = idx * 10
        m.updated_at = now
    db.commit()

    today = datetime.date.today()
    collected_by_ms: Dict[UUID, float] = {}
    for t in project.transactions or []:
        if t.tx_type == "income" and t.status == "paid" and t.milestone_id:
            collected_by_ms[t.milestone_id] = collected_by_ms.get(t.milestone_id, 0.0) + float(t.amount or 0.0)

    return [
        _serialize_milestone(m, today, float(project.contract_value or 0.0), collected_by_ms)
        for m in ordered
    ]


@router.put("/projects/{project_id}/milestones/{milestone_id}", response_model=ProjectMilestoneOut)
def update_project_milestone(
    project_id: UUID,
    milestone_id: UUID,
    payload: ProjectMilestoneUpsertRequest,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    project = (
        db.query(ConstructionProject)
        .filter(ConstructionProject.id == project_id, ConstructionProject.deleted_at.is_(None))
        .first()
    )
    if not project:
        raise HTTPException(status_code=404, detail="Không tìm thấy công trình.")
    _assert_company_access(current_user, project.owner_company_id)

    m = (
        db.query(ProjectMilestone)
        .filter(ProjectMilestone.id == milestone_id, ProjectMilestone.project_id == project.id)
        .first()
    )
    if not m:
        raise HTTPException(status_code=404, detail="Không tìm thấy mốc tiến độ.")

    m.phase = payload.phase
    m.title = payload.title.strip()
    m.description = (payload.description or "").strip()
    m.planned_date = payload.planned_date
    m.actual_date = payload.actual_date
    m.status = payload.status
    if m.status == "completed" and m.actual_date is None:
        m.actual_date = datetime.date.today()
    elif m.status == "pending":
        m.actual_date = None
    m.weight_percent = payload.weight_percent
    m.payment_trigger_percent = payload.payment_trigger_percent
    if payload.payment_status in ("unpaid", "partial", "paid"):
        m.payment_status = payload.payment_status
    if payload.sort_order is not None:
        m.sort_order = payload.sort_order
    if payload.evidence_photos is not None:
        m.evidence_photos = [str(u).strip() for u in payload.evidence_photos if str(u).strip()]
    m.notes = (payload.notes or "").strip()
    m.updated_at = datetime.datetime.utcnow()

    # Dịch chuyển dây chuyền các mốc chưa xong phía sau nếu nhà thầu chọn Cascade Shift
    if payload.cascade_shift_days and payload.cascade_shift_days != 0:
        delta = datetime.timedelta(days=int(payload.cascade_shift_days))
        later_ms = (
            db.query(ProjectMilestone)
            .filter(
                ProjectMilestone.project_id == project.id,
                ProjectMilestone.sort_order > m.sort_order,
                ProjectMilestone.status.in_(["pending", "in_progress"]),
            )
            .all()
        )
        for lm in later_ms:
            if lm.planned_date:
                lm.planned_date = lm.planned_date + delta
        if project.expected_end_date:
            project.expected_end_date = project.expected_end_date + delta

    db.commit()
    db.refresh(m)
    paid_sum = (
        db.query(func.coalesce(func.sum(ProjectTransaction.amount), 0.0))
        .filter(
            ProjectTransaction.project_id == project.id,
            ProjectTransaction.milestone_id == m.id,
            ProjectTransaction.tx_type == "income",
            ProjectTransaction.status == "paid",
        )
        .scalar()
        or 0.0
    )
    return _serialize_milestone(
        m,
        datetime.date.today(),
        float(project.contract_value or 0.0),
        {m.id: float(paid_sum)},
    )


@router.delete("/projects/{project_id}/milestones/{milestone_id}")
def delete_project_milestone(
    project_id: UUID,
    milestone_id: UUID,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    project = (
        db.query(ConstructionProject)
        .filter(ConstructionProject.id == project_id, ConstructionProject.deleted_at.is_(None))
        .first()
    )
    if not project:
        raise HTTPException(status_code=404, detail="Không tìm thấy công trình.")
    _assert_company_access(current_user, project.owner_company_id)

    m = (
        db.query(ProjectMilestone)
        .filter(ProjectMilestone.id == milestone_id, ProjectMilestone.project_id == project.id)
        .first()
    )
    if not m:
        raise HTTPException(status_code=404, detail="Không tìm thấy mốc tiến độ.")
    db.delete(m)
    db.commit()
    return {"ok": True}


# ==================== 7. PROJECT TRANSACTIONS (SỔ SÁCH THU – CHI) ====================

@router.post("/projects/{project_id}/transactions", response_model=ProjectTransactionOut)
def create_project_transaction(
    project_id: UUID,
    payload: ProjectTransactionUpsertRequest,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    require_feature(db, current_user, "project_finance_ledger", "Sổ sách Thu – Chi công trình")

    project = (
        db.query(ConstructionProject)
        .filter(ConstructionProject.id == project_id, ConstructionProject.deleted_at.is_(None))
        .first()
    )
    if not project:
        raise HTTPException(status_code=404, detail="Không tìm thấy công trình.")
    _assert_company_access(current_user, project.owner_company_id)

    cp_name = (payload.counterparty_name or "").strip() or None
    if payload.counterparty_contact_id and not cp_name:
        cp = db.query(MyContact).filter(MyContact.id == payload.counterparty_contact_id).first()
        if cp:
            cp_name = cp.full_name

    tx = ProjectTransaction(
        project_id=project.id,
        owner_company_id=project.owner_company_id,
        tx_type=payload.tx_type,
        category=payload.category.strip(),
        title=payload.title.strip(),
        amount=payload.amount,
        tx_date=payload.tx_date,
        status=payload.status if payload.status in ("paid", "planned") else "paid",
        payment_method=payload.payment_method if payload.payment_method in ("bank_transfer", "cash", "other") else "bank_transfer",
        milestone_id=payload.milestone_id,
        counterparty_contact_id=payload.counterparty_contact_id,
        counterparty_name=cp_name,
        receipt_url=payload.receipt_url,
        notes=(payload.notes or "").strip(),
        created_by_user_id=current_user.id,
    )
    db.add(tx)
    db.commit()
    db.refresh(tx)
    return _serialize_transaction(tx)


@router.put("/projects/{project_id}/transactions/{tx_id}", response_model=ProjectTransactionOut)
def update_project_transaction(
    project_id: UUID,
    tx_id: UUID,
    payload: ProjectTransactionUpsertRequest,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    project = (
        db.query(ConstructionProject)
        .filter(ConstructionProject.id == project_id, ConstructionProject.deleted_at.is_(None))
        .first()
    )
    if not project:
        raise HTTPException(status_code=404, detail="Không tìm thấy công trình.")
    _assert_company_access(current_user, project.owner_company_id)

    tx = (
        db.query(ProjectTransaction)
        .filter(ProjectTransaction.id == tx_id, ProjectTransaction.project_id == project.id)
        .first()
    )
    if not tx:
        raise HTTPException(status_code=404, detail="Không tìm thấy khoản thu chi.")

    tx.tx_type = payload.tx_type
    tx.category = payload.category.strip()
    tx.title = payload.title.strip()
    tx.amount = payload.amount
    tx.tx_date = payload.tx_date
    tx.status = payload.status if payload.status in ("paid", "planned") else "paid"
    tx.payment_method = payload.payment_method if payload.payment_method in ("bank_transfer", "cash", "other") else "bank_transfer"
    tx.milestone_id = payload.milestone_id
    tx.counterparty_contact_id = payload.counterparty_contact_id
    tx.counterparty_name = (payload.counterparty_name or "").strip() or None
    tx.receipt_url = payload.receipt_url
    tx.notes = (payload.notes or "").strip()
    tx.updated_at = datetime.datetime.utcnow()

    db.commit()
    db.refresh(tx)
    return _serialize_transaction(tx)


@router.delete("/projects/{project_id}/transactions/{tx_id}")
def delete_project_transaction(
    project_id: UUID,
    tx_id: UUID,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    project = (
        db.query(ConstructionProject)
        .filter(ConstructionProject.id == project_id, ConstructionProject.deleted_at.is_(None))
        .first()
    )
    if not project:
        raise HTTPException(status_code=404, detail="Không tìm thấy công trình.")
    _assert_company_access(current_user, project.owner_company_id)

    tx = (
        db.query(ProjectTransaction)
        .filter(ProjectTransaction.id == tx_id, ProjectTransaction.project_id == project.id)
        .first()
    )
    if not tx:
        raise HTTPException(status_code=404, detail="Không tìm thấy khoản thu chi.")
    db.delete(tx)
    db.commit()
    return {"ok": True}


# ==================== 8. COMPANY CUSTOM PRICING (ĐƠN GIÁ DỰ TOÁN RIÊNG) ====================

def _serialize_pricing_row(m: PricingMaterial) -> Dict[str, Any]:
    return {
        "id": str(m.id),
        "code": m.code,
        "name": m.name,
        "category": m.category,
        "unit": m.unit,
        "unit_price": float(m.unit_price or 0.0),
        "coverage_rate": m.coverage_rate,
        "description": m.description or "",
        "is_active": bool(m.is_active),
        "owner_company_id": m.owner_company_id,
        "updated_at": m.updated_at.isoformat() if m.updated_at else None,
    }


def _slugify_pricing_code(name: str) -> str:
    raw = re.sub(r"[^a-zA-Z0-9]+", "_", name.strip().lower()).strip("_")
    return f"cty_{raw[:45]}_{int(datetime.datetime.utcnow().timestamp()) % 10000}"


@router.get("/pricing", response_model=CompanyPricingListOut)
def list_company_pricing(
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    """Hiển thị 2 phần rõ ràng: Đơn giá riêng của Công ty & Đơn giá chuẩn hệ thống (đang dùng mặc định)."""
    owner_id = _owner_scope(current_user)
    perms = get_user_effective_permissions(db, current_user)
    can_edit = perms["is_unlimited"] or ("custom_company_pricing" in perms["features"])
    quota_limit = -1 if perms["is_unlimited"] else int(perms["quotas"].get("max_custom_pricing_items", -1))

    company_rows = (
        db.query(PricingMaterial)
        .filter(PricingMaterial.owner_company_id == owner_id, PricingMaterial.category != "system")
        .order_by(PricingMaterial.category.asc(), PricingMaterial.sort_order.asc(), PricingMaterial.updated_at.desc())
        .all()
    )
    system_rows = (
        db.query(PricingMaterial)
        .filter(
            or_(PricingMaterial.owner_company_id.is_(None), PricingMaterial.owner_company_id == ""),
            PricingMaterial.is_active.is_(True),
            PricingMaterial.category != "system",
        )
        .order_by(PricingMaterial.category.asc(), PricingMaterial.sort_order.asc())
        .all()
    )

    overridden_codes = {r.code for r in company_rows}
    system_serialized = []
    for s in system_rows:
        d = _serialize_pricing_row(s)
        d["overridden_by_company"] = s.code in overridden_codes
        system_serialized.append(d)

    return CompanyPricingListOut(
        company_items=[_serialize_pricing_row(r) for r in company_rows],
        system_defaults=system_serialized,
        quota_limit=quota_limit,
        quota_used=len(company_rows),
        can_edit=can_edit,
    )


@router.post("/pricing")
def create_company_pricing(
    payload: CompanyPricingUpsertRequest,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    require_feature(db, current_user, "custom_company_pricing", "Quản lý Đơn giá dự toán riêng của Công ty")
    require_quota(db, current_user, "max_custom_pricing_items", "hạng mục đơn giá riêng")

    owner_id = _owner_scope(current_user)
    code = (payload.code or "").strip().lower() or _slugify_pricing_code(payload.name)

    existing = (
        db.query(PricingMaterial)
        .filter(PricingMaterial.owner_company_id == owner_id, PricingMaterial.code == code)
        .first()
    )
    if existing:
        existing.name = payload.name.strip()
        existing.category = payload.category
        existing.unit = payload.unit.strip()
        existing.unit_price = payload.unit_price
        existing.coverage_rate = payload.coverage_rate
        existing.description = (payload.description or "").strip()
        existing.is_active = payload.is_active
        existing.updated_at = datetime.datetime.utcnow()
        db.commit()
        db.refresh(existing)
        return _serialize_pricing_row(existing)

    row = PricingMaterial(
        code=code,
        name=payload.name.strip(),
        category=payload.category if payload.category in ("construction", "finishing", "paint", "addon") else "construction",
        unit=payload.unit.strip() or "VNĐ/m²",
        unit_price=payload.unit_price,
        coverage_rate=payload.coverage_rate,
        description=(payload.description or "").strip(),
        is_active=payload.is_active,
        owner_company_id=owner_id,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _serialize_pricing_row(row)


@router.put("/pricing/{item_id}")
def update_company_pricing(
    item_id: UUID,
    payload: CompanyPricingUpsertRequest,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    require_feature(db, current_user, "custom_company_pricing", "Quản lý Đơn giá dự toán riêng của Công ty")
    row = db.query(PricingMaterial).filter(PricingMaterial.id == item_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Không tìm thấy hạng mục đơn giá.")
    if not row.owner_company_id:
        raise HTTPException(status_code=403, detail="Không thể sửa trực tiếp đơn giá gốc hệ thống — hãy tạo đơn giá riêng của công ty.")
    _assert_company_access(current_user, row.owner_company_id)

    row.name = payload.name.strip()
    if payload.category in ("construction", "finishing", "paint", "addon"):
        row.category = payload.category
    row.unit = payload.unit.strip() or row.unit
    row.unit_price = payload.unit_price
    row.coverage_rate = payload.coverage_rate
    row.description = (payload.description or "").strip()
    row.is_active = payload.is_active
    row.updated_at = datetime.datetime.utcnow()
    db.commit()
    db.refresh(row)
    return _serialize_pricing_row(row)


@router.delete("/pricing/{item_id}")
def delete_company_pricing(
    item_id: UUID,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    row = db.query(PricingMaterial).filter(PricingMaterial.id == item_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Không tìm thấy hạng mục đơn giá.")
    if not row.owner_company_id:
        raise HTTPException(status_code=403, detail="Không thể xóa đơn giá gốc của hệ thống.")
    _assert_company_access(current_user, row.owner_company_id)
    db.delete(row)
    db.commit()
    return {"ok": True}


# ==================== 9. UPLOAD ẢNH NGHIỆM THU / HÓA ĐƠN CÔNG TRÌNH (ĐỢT 2) ====================

@router.post("/upload-image")
async def company_upload_image(
    file: UploadFile = File(...),
    folder: str = Form("evidence"),
    current_user: User = Depends(require_company_or_admin),
):
    """Upload ảnh chụp hiện trường nghiệm thu mốc thi công hoặc ảnh hóa đơn/chứng từ thu chi."""
    orig_name = file.filename or "photo.jpg"
    ext = Path(orig_name).suffix.lower()
    if ext not in ALLOWED_COMPANY_IMAGE_EXTS:
        raise HTTPException(
            status_code=400,
            detail="Chỉ hỗ trợ file ảnh định dạng PNG, JPG, JPEG, WEBP hoặc GIF.",
        )

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="File ảnh trống.")
    if len(data) > MAX_COMPANY_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="Dung lượng ảnh vượt quá giới hạn 10 MB.")

    safe_folder = re.sub(r"[^a-zA-Z0-9_-]+", "", folder or "evidence")[:32] or "evidence"
    stem = re.sub(r"[^a-zA-Z0-9_-]+", "-", Path(orig_name).stem).strip("-").lower()[:36] or "img"
    filename = f"{stem}-{uuid4().hex[:8]}{ext}"

    target_dir = COMPANY_UPLOADS_DIR / safe_folder
    target_dir.mkdir(parents=True, exist_ok=True)
    (target_dir / filename).write_bytes(data)

    return {
        "url": f"/static/uploads/company/{safe_folder}/{filename}",
        "filename": filename,
        "size": len(data),
    }


@router.post("/projects/{project_id}/milestones/{milestone_id}/photos", response_model=ProjectMilestoneOut)
async def upload_milestone_evidence_photo(
    project_id: UUID,
    milestone_id: UUID,
    file: UploadFile = File(...),
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    """Tải trực tiếp 1 ảnh nghiệm thu hiện trường và đính ngay vào mốc thi công."""
    project = (
        db.query(ConstructionProject)
        .filter(ConstructionProject.id == project_id, ConstructionProject.deleted_at.is_(None))
        .first()
    )
    if not project:
        raise HTTPException(status_code=404, detail="Không tìm thấy công trình.")
    _assert_company_access(current_user, project.owner_company_id)

    m = (
        db.query(ProjectMilestone)
        .filter(ProjectMilestone.id == milestone_id, ProjectMilestone.project_id == project.id)
        .first()
    )
    if not m:
        raise HTTPException(status_code=404, detail="Không tìm thấy mốc thi công.")

    uploaded = await company_upload_image(file=file, folder="milestones", current_user=current_user)
    photos = list(m.evidence_photos or [])
    photos.append(uploaded["url"])
    m.evidence_photos = photos
    m.updated_at = datetime.datetime.utcnow()
    db.commit()
    db.refresh(m)

    paid_sum = (
        db.query(func.coalesce(func.sum(ProjectTransaction.amount), 0.0))
        .filter(
            ProjectTransaction.project_id == project.id,
            ProjectTransaction.milestone_id == m.id,
            ProjectTransaction.tx_type == "income",
            ProjectTransaction.status == "paid",
        )
        .scalar()
        or 0.0
    )
    return _serialize_milestone(m, datetime.date.today(), float(project.contract_value or 0.0), {m.id: float(paid_sum)})


# ==================== 10. PHỤ LỤC PHÁT SINH TĂNG / GIẢM (+/-) (ĐỢT 2) ====================

@router.post("/projects/{project_id}/variations", response_model=ProjectVariationOut)
def create_project_variation(
    project_id: UUID,
    payload: ProjectVariationUpsertRequest,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    project = (
        db.query(ConstructionProject)
        .filter(ConstructionProject.id == project_id, ConstructionProject.deleted_at.is_(None))
        .first()
    )
    if not project:
        raise HTTPException(status_code=404, detail="Không tìm thấy công trình.")
    _assert_company_access(current_user, project.owner_company_id)

    st = payload.status if payload.status in ("pending", "approved", "rejected") else "pending"
    approved_dt = payload.approved_date or (datetime.date.today() if st == "approved" else None)

    v = ProjectVariation(
        project_id=project.id,
        owner_company_id=project.owner_company_id,
        title=payload.title.strip(),
        description=(payload.description or "").strip(),
        variation_type=payload.variation_type,
        amount=payload.amount,
        status=st,
        recorded_date=payload.recorded_date,
        approved_date=approved_dt,
        evidence_url=payload.evidence_url,
        notes=(payload.notes or "").strip(),
    )
    db.add(v)
    db.commit()
    db.refresh(v)
    return _serialize_variation(v)


@router.put("/projects/{project_id}/variations/{variation_id}", response_model=ProjectVariationOut)
def update_project_variation(
    project_id: UUID,
    variation_id: UUID,
    payload: ProjectVariationUpsertRequest,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    project = (
        db.query(ConstructionProject)
        .filter(ConstructionProject.id == project_id, ConstructionProject.deleted_at.is_(None))
        .first()
    )
    if not project:
        raise HTTPException(status_code=404, detail="Không tìm thấy công trình.")
    _assert_company_access(current_user, project.owner_company_id)

    v = (
        db.query(ProjectVariation)
        .filter(ProjectVariation.id == variation_id, ProjectVariation.project_id == project.id)
        .first()
    )
    if not v:
        raise HTTPException(status_code=404, detail="Không tìm thấy hạng mục phát sinh.")

    st = payload.status if payload.status in ("pending", "approved", "rejected") else v.status
    v.title = payload.title.strip()
    v.description = (payload.description or "").strip()
    v.variation_type = payload.variation_type
    v.amount = payload.amount
    v.status = st
    v.recorded_date = payload.recorded_date
    v.approved_date = payload.approved_date or (datetime.date.today() if st == "approved" and not v.approved_date else v.approved_date)
    if st != "approved":
        v.approved_date = None
    v.evidence_url = payload.evidence_url
    v.notes = (payload.notes or "").strip()
    v.updated_at = datetime.datetime.utcnow()

    db.commit()
    db.refresh(v)
    return _serialize_variation(v)


@router.delete("/projects/{project_id}/variations/{variation_id}")
def delete_project_variation(
    project_id: UUID,
    variation_id: UUID,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    project = (
        db.query(ConstructionProject)
        .filter(ConstructionProject.id == project_id, ConstructionProject.deleted_at.is_(None))
        .first()
    )
    if not project:
        raise HTTPException(status_code=404, detail="Không tìm thấy công trình.")
    _assert_company_access(current_user, project.owner_company_id)

    v = (
        db.query(ProjectVariation)
        .filter(ProjectVariation.id == variation_id, ProjectVariation.project_id == project.id)
        .first()
    )
    if not v:
        raise HTTPException(status_code=404, detail="Không tìm thấy hạng mục phát sinh.")
    db.delete(v)
    db.commit()
    return {"ok": True}


# ==================== 11. CỔNG CHỦ NHÀ XEM TIẾN ĐỘ (READ-ONLY — ẨN HOÀN TOÀN CHI PHÍ NỘI BỘ!) ====================

def _build_client_progress_response(project: ConstructionProject, db: Session) -> ClientProjectProgressOut:
    today = datetime.date.today()
    owner_user = db.query(User).filter(User.id == project.owner_company_id).first()
    company_name = (owner_user.company_name or owner_user.full_name) if owner_user else "Đơn vị thi công"

    active_ms = [m for m in (project.milestones or []) if m.status != "skipped"]
    total_weight = sum(float(m.weight_percent or 0.0) for m in active_ms)
    done_ms = [m for m in active_ms if m.status == "completed"]
    if total_weight > 0:
        progress_pct = round((sum(float(m.weight_percent or 0.0) for m in done_ms) / total_weight) * 100.0, 1)
    elif active_ms:
        progress_pct = round((len(done_ms) / len(active_ms)) * 100.0, 1)
    else:
        progress_pct = 0.0

    delayed_cnt = sum(
        1 for m in active_ms if m.status != "completed" and m.planned_date and today > m.planned_date
    )

    customer_income_txs = [t for t in (project.transactions or []) if t.tx_type == "income"]
    collected_by_ms: Dict[UUID, float] = {}
    total_paid = 0.0
    for t in customer_income_txs:
        if t.status == "paid":
            total_paid += float(t.amount or 0.0)
            if t.milestone_id:
                collected_by_ms[t.milestone_id] = collected_by_ms.get(t.milestone_id, 0.0) + float(t.amount or 0.0)

    approved_vars = [v for v in (project.variations or []) if v.status == "approved"]
    approved_var_net = sum(
        float(v.amount or 0.0) if v.variation_type == "addition" else -float(v.amount or 0.0)
        for v in approved_vars
    )
    contract_val = float(project.contract_value or 0.0)
    adjusted_contract = max(0.0, contract_val + approved_var_net)
    remaining = max(0.0, adjusted_contract - total_paid)

    dsn = project.design
    thumb = project.thumbnail_url or (dsn.thumbnail_url if dsn else None) or (dsn.composite_image_url if dsn else None)

    return ClientProjectProgressOut(
        project_id=project.id,
        code=project.code,
        name=project.name,
        company_name=company_name,
        site_address=project.site_address,
        land_area_m2=project.land_area_m2,
        total_floor_area_m2=project.total_floor_area_m2,
        floors=int(project.floors or 2),
        contract_type=project.contract_type,
        status=project.status,
        start_date=project.start_date,
        expected_end_date=project.expected_end_date,
        actual_end_date=project.actual_end_date,
        site_manager_name=project.site_manager_name,
        site_manager_phone=project.site_manager_phone,
        customer_name=project.customer_contact.full_name if project.customer_contact else None,
        design_id=project.design_id,
        design_name=dsn.name if dsn else None,
        design_url=project.design_url or (f"/design/{project.design_id}" if project.design_id else None),
        thumbnail_url=thumb,
        progress_percent=progress_pct,
        milestones_completed=len(done_ms),
        milestones_total=len(active_ms),
        delayed_milestones_count=delayed_cnt,
        contract_value=contract_val,
        approved_variation_net=approved_var_net,
        adjusted_contract_value=adjusted_contract,
        total_customer_paid=total_paid,
        customer_remaining=remaining,
        milestones=[
            _serialize_milestone(m, today, contract_val, collected_by_ms)
            for m in (project.milestones or [])
            if m.status != "skipped"
        ],
        approved_variations=[_serialize_variation(v) for v in approved_vars],
        customer_payments=[
            ClientPaymentRowOut(
                id=t.id,
                title=t.title,
                category=t.category,
                amount=float(t.amount or 0.0),
                tx_date=t.tx_date,
                status=t.status,
                payment_method=t.payment_method,
                milestone_title=t.milestone.title if t.milestone else None,
                receipt_url=t.receipt_url,
            )
            for t in customer_income_txs
        ],
    )


@router.get("/client-progress/{share_token}", response_model=ClientProjectProgressOut)
def get_client_progress_by_share_token(
    share_token: str,
    db: Session = Depends(get_db),
):
    """Trang xem tiến độ chỉ đọc cho Chủ nhà thông qua link chia sẻ riêng tư của công trình."""
    project = (
        db.query(ConstructionProject)
        .options(
            joinedload(ConstructionProject.customer_contact),
            joinedload(ConstructionProject.design),
            joinedload(ConstructionProject.milestones),
            joinedload(ConstructionProject.transactions).joinedload(ProjectTransaction.milestone),
            joinedload(ConstructionProject.variations),
        )
        .filter(
            ConstructionProject.client_share_token == share_token.strip(),
            ConstructionProject.deleted_at.is_(None),
        )
        .first()
    )
    if not project:
        raise HTTPException(status_code=404, detail="Đường dẫn theo dõi tiến độ công trình không tồn tại hoặc đã bị gỡ.")
    return _build_client_progress_response(project, db)


@router.get("/my-home-projects", response_model=List[ClientProjectCardOut])
def list_my_home_projects_for_customer(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Dành cho Chủ nhà đã đăng nhập: tự động hiển thị các công trình mà nhà thầu đã liên kết tài khoản của họ."""
    contact_ids = [
        row[0]
        for row in db.query(MyContact.id)
        .filter(MyContact.user_id == current_user.id, MyContact.deleted_at.is_(None))
        .all()
    ]
    if not contact_ids:
        return []

    projects = (
        db.query(ConstructionProject)
        .options(joinedload(ConstructionProject.milestones), joinedload(ConstructionProject.design))
        .filter(
            ConstructionProject.customer_contact_id.in_(contact_ids),
            ConstructionProject.deleted_at.is_(None),
        )
        .order_by(ConstructionProject.updated_at.desc())
        .all()
    )

    owner_ids = list({p.owner_company_id for p in projects})
    owner_map: Dict[str, str] = {}
    if owner_ids:
        for u in db.query(User).filter(User.id.in_(owner_ids)).all():
            owner_map[str(u.id)] = u.company_name or u.full_name

    cards: List[ClientProjectCardOut] = []
    for p in projects:
        if not p.client_share_token:
            p.client_share_token = secrets.token_urlsafe(16)
        active_ms = [m for m in (p.milestones or []) if m.status != "skipped"]
        done_ms = [m for m in active_ms if m.status == "completed"]
        tw = sum(float(m.weight_percent or 0.0) for m in active_ms)
        pct = round((sum(float(m.weight_percent or 0.0) for m in done_ms) / tw) * 100.0, 1) if tw > 0 else 0.0
        dsn = p.design
        thumb = p.thumbnail_url or (dsn.thumbnail_url if dsn else None) or (dsn.composite_image_url if dsn else None)
        cards.append(
            ClientProjectCardOut(
                project_id=p.id,
                code=p.code,
                name=p.name,
                company_name=owner_map.get(p.owner_company_id, "Đơn vị thi công"),
                status=p.status,
                floors=int(p.floors or 2),
                start_date=p.start_date,
                expected_end_date=p.expected_end_date,
                progress_percent=pct,
                milestones_completed=len(done_ms),
                milestones_total=len(active_ms),
                client_share_token=p.client_share_token,
                thumbnail_url=thumb,
            )
        )
    db.commit()
    return cards


# ==================== 12. COMPANY CUSTOM CATALOG ASSETS (VẬT PHẨM & MẶT TIỀN RIÊNG — ĐỢT 3) ====================

_COMPANY_ALLOWED_ASSET_TYPES = {
    "furniture",
    "wall_art",
    "staircase",
    "wallpaper",
    "floor_tile",
    "ceiling",
    "roof",
    "tum",
    "facade",
}
_COMPANY_ALLOWED_FACADE_STYLES = {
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
_COMPANY_ALLOWED_RAILINGS = {"glass", "iron", "baluster", "planter"}
_COMPANY_ALLOWED_SHADINGS = {"none", "vertical-wood", "horizontal-slat", "breeze-block", "cnc-frame"}
_COMPANY_ALLOWED_CLADDINGS = {"none", "stone", "wood", "dark-frame", "concrete"}
_COMPANY_ALLOWED_COLUMNS = {"minimal", "classical", "framed"}
ALLOWED_COMPANY_CATALOG_ASSET_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".glb", ".gltf"}
MAX_COMPANY_CATALOG_UPLOAD_BYTES = 15 * 1024 * 1024  # 15 MB


def _sanitize_company_asset_metadata(meta: Optional[dict], asset_type: str, override_slug: Optional[str] = None) -> dict:
    cleaned = dict(meta or {})
    for num_key in ("texture_repeat_m", "default_width", "default_depth", "default_height"):
        val = cleaned.get(num_key)
        if val is not None and isinstance(val, (int, float)):
            cleaned[num_key] = round(float(val), 2)
    if asset_type == "facade":
        bs = str(cleaned.get("base_style") or "modern-box").strip()
        cleaned["base_style"] = bs if bs in _COMPANY_ALLOWED_FACADE_STYLES else "modern-box"
        rl = str(cleaned.get("railing_style") or "glass").strip()
        cleaned["railing_style"] = rl if rl in _COMPANY_ALLOWED_RAILINGS else "glass"
        sh = str(cleaned.get("shading_type") or "none").strip()
        cleaned["shading_type"] = sh if sh in _COMPANY_ALLOWED_SHADINGS else "none"
        cl = str(cleaned.get("cladding_material") or "none").strip()
        cleaned["cladding_material"] = cl if cl in _COMPANY_ALLOWED_CLADDINGS else "none"
        co = str(cleaned.get("column_style") or "minimal").strip()
        cleaned["column_style"] = co if co in _COMPANY_ALLOWED_COLUMNS else "minimal"
        cleaned["has_led_trim"] = bool(cleaned.get("has_led_trim", False))
        cleaned["has_planter_box"] = bool(cleaned.get("has_planter_box", False))
        if cleaned.get("short_label") is not None:
            cleaned["short_label"] = str(cleaned["short_label"]).strip()[:32]
    if override_slug and override_slug.strip():
        cleaned["override_slug"] = override_slug.strip()[:100]
    return cleaned


def _serialize_company_catalog_row(a: CatalogAsset) -> Dict[str, Any]:
    meta = dict(a.metadata_json or {}) if isinstance(a.metadata_json, dict) else {}
    return {
        "id": str(a.id),
        "slug": a.slug,
        "override_slug": meta.get("override_slug"),
        "asset_type": a.asset_type,
        "category": a.category,
        "kind": a.kind,
        "name": a.name,
        "description": a.description or "",
        "icon": a.icon or "📦",
        "thumbnail_url": a.thumbnail_url or "",
        "default_color": a.default_color,
        "metadata_json": meta,
        "pricing_material_id": str(a.pricing_material_id) if a.pricing_material_id else None,
        "unit_price": float(a.unit_price) if a.unit_price is not None else None,
        "owner_company_id": a.owner_company_id,
        "sort_order": int(a.sort_order or 0),
        "is_active": bool(a.is_active),
        "updated_at": a.updated_at.isoformat() if a.updated_at else None,
    }


def _build_unique_company_asset_slug(db: Session, owner_id: str, name: str, override_slug: Optional[str] = None) -> str:
    owner_tag = re.sub(r"[^a-zA-Z0-9]", "", owner_id)[:8].lower() or "cty"
    base_src = override_slug.strip() if (override_slug and override_slug.strip()) else name.strip()
    base = re.sub(r"[^a-zA-Z0-9]+", "-", base_src.lower()).strip("-")[:52] or "item"
    candidate = f"cty-{owner_tag}-{base}"
    if not db.query(CatalogAsset.id).filter(CatalogAsset.slug == candidate).first():
        return candidate
    return f"cty-{owner_tag}-{base[:40]}-{uuid4().hex[:6]}"


@router.post("/upload-asset")
async def company_upload_catalog_asset(
    file: UploadFile = File(...),
    folder: str = Form("catalog"),
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    """Upload ảnh đại diện, texture vật liệu hoặc file mô hình 3D (.glb/.gltf) cho vật phẩm riêng của Công ty."""
    require_feature(db, current_user, "custom_company_catalog", "Kho Vật phẩm & Mặt tiền riêng của Công ty")
    orig_name = file.filename or "asset.png"
    ext = Path(orig_name).suffix.lower()
    if ext not in ALLOWED_COMPANY_CATALOG_ASSET_EXTS:
        raise HTTPException(
            status_code=400,
            detail="Chỉ hỗ trợ ảnh (PNG, JPG, WEBP, SVG, GIF) hoặc mô hình 3D (.glb, .gltf).",
        )
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="File tải lên trống.")
    if len(data) > MAX_COMPANY_CATALOG_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="Dung lượng file vượt quá giới hạn 15 MB.")

    safe_folder = re.sub(r"[^a-zA-Z0-9_-]+", "", folder or "catalog")[:32] or "catalog"
    stem = re.sub(r"[^a-zA-Z0-9_-]+", "-", Path(orig_name).stem).strip("-").lower()[:36] or "asset"
    filename = f"{stem}-{uuid4().hex[:8]}{ext}"

    target_dir = COMPANY_UPLOADS_DIR / safe_folder
    target_dir.mkdir(parents=True, exist_ok=True)
    (target_dir / filename).write_bytes(data)

    return {
        "url": f"/static/uploads/company/{safe_folder}/{filename}",
        "filename": filename,
        "size": len(data),
    }


@router.get("/catalog", response_model=CompanyCatalogListOut)
def list_company_catalog(
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    """Trả về danh sách vật phẩm & mặt tiền riêng của công ty + danh mục chuẩn mặc định để gộp 1 bảng dễ dùng."""
    owner_id = _owner_scope(current_user)
    perms = get_user_effective_permissions(db, current_user)
    can_edit = perms["is_unlimited"] or ("custom_company_catalog" in perms["features"])
    quota_limit = -1 if perms["is_unlimited"] else int(perms["quotas"].get("max_custom_catalog_items", -1))

    company_rows = (
        db.query(CatalogAsset)
        .filter(CatalogAsset.owner_company_id == owner_id)
        .order_by(CatalogAsset.sort_order.asc(), CatalogAsset.updated_at.desc())
        .all()
    )
    system_rows = (
        db.query(CatalogAsset)
        .filter(
            or_(CatalogAsset.owner_company_id.is_(None), CatalogAsset.owner_company_id == ""),
            CatalogAsset.is_active.is_(True),
        )
        .order_by(CatalogAsset.asset_type.asc(), CatalogAsset.sort_order.asc(), CatalogAsset.created_at.asc())
        .all()
    )

    return CompanyCatalogListOut(
        company_items=[_serialize_company_catalog_row(r) for r in company_rows],
        system_defaults=[_serialize_company_catalog_row(r) for r in system_rows],
        quota_limit=quota_limit,
        quota_used=len(company_rows),
        can_edit=can_edit,
    )


@router.post("/catalog")
def create_company_catalog_asset(
    payload: CompanyCatalogAssetUpsertRequest,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    require_feature(db, current_user, "custom_company_catalog", "Kho Vật phẩm & Mặt tiền riêng của Công ty")
    owner_id = _owner_scope(current_user)
    asset_type = payload.asset_type if payload.asset_type in _COMPANY_ALLOWED_ASSET_TYPES else "furniture"
    ov_slug = (payload.override_slug or "").strip() or None

    # Nếu đang tùy chỉnh từ 1 vật phẩm chuẩn đã có bản riêng của công ty thì cập nhật luôn bản riêng đó
    if ov_slug:
        existing_company = (
            db.query(CatalogAsset)
            .filter(CatalogAsset.owner_company_id == owner_id)
            .all()
        )
        for ex in existing_company:
            ex_ov = (ex.metadata_json or {}).get("override_slug") if isinstance(ex.metadata_json, dict) else None
            if ex_ov == ov_slug:
                ex.name = payload.name.strip()
                ex.description = (payload.description or "").strip()
                ex.icon = (payload.icon or ex.icon or "📦").strip()[:16]
                if payload.thumbnail_url.strip():
                    ex.thumbnail_url = payload.thumbnail_url.strip()
                ex.default_color = payload.default_color
                ex.metadata_json = _sanitize_company_asset_metadata(payload.metadata_json, asset_type, ov_slug)
                ex.pricing_material_id = payload.pricing_material_id
                ex.unit_price = payload.unit_price
                ex.is_active = payload.is_active
                ex.updated_at = datetime.datetime.utcnow()
                db.commit()
                db.refresh(ex)
                return _serialize_company_catalog_row(ex)

    require_quota(db, current_user, "max_custom_catalog_items", "vật phẩm & mặt tiền riêng")

    slug = _build_unique_company_asset_slug(db, owner_id, payload.name, ov_slug)
    clean_meta = _sanitize_company_asset_metadata(payload.metadata_json, asset_type, ov_slug)
    kind_val = payload.kind.strip()
    if asset_type == "facade" and not ov_slug:
        # Mặt tiền riêng dùng slug làm kind để nhận diện chuẩn trên giao diện Studio 3D
        kind_val = slug

    thumb = (payload.thumbnail_url or "").strip() or "/static/catalog/default-item.svg"
    row = CatalogAsset(
        slug=slug,
        asset_type=asset_type,
        category=payload.category.strip() or "living",
        kind=kind_val,
        name=payload.name.strip(),
        description=(payload.description or "").strip(),
        icon=(payload.icon or "📦").strip()[:16],
        thumbnail_url=thumb,
        default_color=payload.default_color,
        metadata_json=clean_meta,
        pricing_material_id=payload.pricing_material_id,
        unit_price=payload.unit_price,
        owner_company_id=owner_id,
        sort_order=payload.sort_order,
        is_active=payload.is_active,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _serialize_company_catalog_row(row)


@router.put("/catalog/{asset_id}")
def update_company_catalog_asset(
    asset_id: UUID,
    payload: CompanyCatalogAssetUpsertRequest,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    require_feature(db, current_user, "custom_company_catalog", "Kho Vật phẩm & Mặt tiền riêng của Công ty")
    row = db.query(CatalogAsset).filter(CatalogAsset.id == asset_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Không tìm thấy vật phẩm.")
    if not row.owner_company_id:
        raise HTTPException(status_code=403, detail="Không thể sửa trực tiếp vật phẩm gốc hệ thống.")
    _assert_company_access(current_user, row.owner_company_id)

    asset_type = payload.asset_type if payload.asset_type in _COMPANY_ALLOWED_ASSET_TYPES else row.asset_type
    prev_ov = (row.metadata_json or {}).get("override_slug") if isinstance(row.metadata_json, dict) else None
    ov_slug = (payload.override_slug or prev_ov or "").strip() or None

    row.asset_type = asset_type
    row.category = payload.category.strip() or row.category
    if payload.kind.strip():
        row.kind = payload.kind.strip()
    row.name = payload.name.strip()
    row.description = (payload.description or "").strip()
    row.icon = (payload.icon or row.icon or "📦").strip()[:16]
    if payload.thumbnail_url.strip():
        row.thumbnail_url = payload.thumbnail_url.strip()
    row.default_color = payload.default_color
    row.metadata_json = _sanitize_company_asset_metadata(payload.metadata_json, asset_type, ov_slug)
    row.pricing_material_id = payload.pricing_material_id
    row.unit_price = payload.unit_price
    row.sort_order = payload.sort_order
    row.is_active = payload.is_active
    row.updated_at = datetime.datetime.utcnow()

    db.commit()
    db.refresh(row)
    return _serialize_company_catalog_row(row)


@router.delete("/catalog/{asset_id}")
def delete_company_catalog_asset(
    asset_id: UUID,
    current_user: User = Depends(require_company_or_admin),
    db: Session = Depends(get_db),
):
    row = db.query(CatalogAsset).filter(CatalogAsset.id == asset_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Không tìm thấy vật phẩm.")
    if not row.owner_company_id:
        raise HTTPException(status_code=403, detail="Không thể xóa vật phẩm gốc của hệ thống.")
    _assert_company_access(current_user, row.owner_company_id)
    db.delete(row)
    db.commit()
    return {"ok": True}
