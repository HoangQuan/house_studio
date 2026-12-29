"""
Service quản lý Ma trận Tính năng, Gói dịch vụ (plans) & Hạn mức (subscriptions) theo chuẩn LMS-AI.
- ADMIN: luôn tự động không giới hạn (-1) mọi quota & mở toàn bộ tính năng.
- COMPANY_ADMIN / USER: đọc gói hiệu lực từ bảng subscriptions (fallback về gói mặc định theo role),
  cộng extra_features, trừ blocked_features, ghi đè custom_quotas.
"""

import datetime
from typing import Any, Dict, List, Optional
from fastapi import HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.ai_call_log import AICallLog
from app.models.catalog_asset import CatalogAsset
from app.models.company_project import ConstructionProject, MyContact
from app.models.house_design import HouseDesign
from app.models.plan import Plan, Subscription
from app.models.pricing_material import PricingMaterial
from app.models.user import User


MASTER_FEATURE_CATALOG: List[Dict[str, Any]] = [
    # 1. Thiết kế 3D & AI
    {
        "key": "ai_house_generator",
        "name": "Tạo phương án kiến trúc 3D bằng AI",
        "category": "DESIGN_STUDIO_AI",
        "description": "Dựng mô hình nhà 3D, mặt bằng 2D và phân tích công năng tự động từ mô tả tiếng Việt",
        "target_roles": ["USER", "COMPANY_ADMIN"],
    },
    {
        "key": "ai_chat_architect",
        "name": "Chat chỉnh sửa 3D trực tiếp với Kiến trúc sư AI",
        "category": "DESIGN_STUDIO_AI",
        "description": "Nhắn tin hoặc nói giọng nói để thêm phòng, đổi mái, đổi sơn, chỉnh mặt tiền tức thì",
        "target_roles": ["USER", "COMPANY_ADMIN"],
    },
    {
        "key": "ai_land_composite",
        "name": "Ghép ảnh ngôi nhà 3D vào ảnh khu đất thật bằng AI",
        "category": "DESIGN_STUDIO_AI",
        "description": "Tạo ảnh phối cảnh thực tế ghép đúng ngôi nhà 3D vào mảnh đất của khách hàng",
        "target_roles": ["USER", "COMPANY_ADMIN"],
    },
    {
        "key": "irregular_lot_solver",
        "name": "Thiết kế thông minh cho đất méo / nở hậu / thóp hậu",
        "category": "DESIGN_STUDIO_AI",
        "description": "Vẽ dáng đất 2D đa giác và sinh 3 phương án Pareto tối ưu diện tích, sáng thoáng, tiết kiệm",
        "target_roles": ["USER", "COMPANY_ADMIN"],
    },
    {
        "key": "premium_catalog_assets",
        "name": "Sử dụng vật phẩm nội thất & mặt tiền kiến trúc PRO",
        "category": "DESIGN_STUDIO_AI",
        "description": "Mở khóa toàn bộ bộ mặt tiền cao cấp, đồ nội thất 3D và vật liệu hạng PRO",
        "target_roles": ["USER", "COMPANY_ADMIN"],
    },

    # 2. Quản lý Công trình & Tiến độ
    {
        "key": "project_management",
        "name": "Tạo & Quản lý hồ sơ Công trình thi công",
        "category": "COMPANY_PROJECTS",
        "description": "Tạo nhiều công trình song song, theo dõi ngày khởi công, ngày hoàn thiện, hợp đồng và chỉ huy trưởng",
        "target_roles": ["COMPANY_ADMIN"],
    },
    {
        "key": "milestone_smart_timeline",
        "name": "Lịch trình mốc thi công thông minh (Dự kiến & Thực tế)",
        "category": "COMPANY_PROJECTS",
        "description": "Tự sinh bộ mốc chuẩn xây dựng (động thổ, đổ móng, đổ mái, cất nóc, bàn giao), cảnh báo trễ & dời lịch tự động",
        "target_roles": ["COMPANY_ADMIN"],
    },
    {
        "key": "project_3d_link",
        "name": "Gắn bản thiết kế 3D Ngôi Nhà Số vào Công trình",
        "category": "COMPANY_PROJECTS",
        "description": "Liên kết trực tiếp hồ sơ công trình với mẫu thiết kế 3D để mở xem ngay tại công trường",
        "target_roles": ["COMPANY_ADMIN"],
    },
    {
        "key": "project_multi_suppliers",
        "name": "Gắn nhiều Nhà cung cấp VLXD & Đội thợ cho từng công trình",
        "category": "COMPANY_PROJECTS",
        "description": "Khai báo danh sách nhà cung cấp vật tư, bê tông tươi, thầu phụ phục vụ từng công trình",
        "target_roles": ["COMPANY_ADMIN"],
    },
    {
        "key": "milestone_evidence_photos",
        "name": "Đính ảnh nghiệm thu hiện trường & ảnh hóa đơn",
        "category": "COMPANY_PROJECTS",
        "description": "Chụp/tải ảnh thi công thực tế lên từng mốc (đổ móng, đổ mái, điện nước) và đính ảnh hóa đơn trong sổ thu-chi",
        "target_roles": ["COMPANY_ADMIN"],
    },
    {
        "key": "client_progress_portal",
        "name": "Chia sẻ tiến độ công trình cho Chủ nhà (chỉ xem)",
        "category": "COMPANY_PROJECTS",
        "description": "Gửi link hoặc mở cho chủ nhà xem tiến độ, ảnh hiện trường và lịch đóng tiền (ẩn hoàn toàn chi phí nội bộ)",
        "target_roles": ["COMPANY_ADMIN"],
    },

    # 3. Tài chính & Danh bạ (CRM)
    {
        "key": "my_contacts_crm",
        "name": "Quản lý Danh bạ Khách hàng & Nhà cung cấp",
        "category": "COMPANY_FINANCE_CRM",
        "description": "Lưu thông tin khách hàng, nhà cung cấp vật tư, đội thợ và kết nối tài khoản đã đăng ký",
        "target_roles": ["COMPANY_ADMIN"],
    },
    {
        "key": "project_finance_ledger",
        "name": "Sổ sách Thu – Chi & Kiểm soát dòng tiền công trình",
        "category": "COMPANY_FINANCE_CRM",
        "description": "Ghi chép tiền vào (khách đóng), tiền ra (vật tư, nhân công, thầu phụ), tính dòng tiền ròng và công nợ",
        "target_roles": ["COMPANY_ADMIN"],
    },
    {
        "key": "milestone_payment_trigger",
        "name": "Gắn đợt thanh toán vào mốc thi công → Tạo phiếu thu 1 chạm",
        "category": "COMPANY_FINANCE_CRM",
        "description": "Tự gợi ý số tiền cần thu của chủ nhà ngay khi bấm hoàn thành mốc đổ móng, đổ mái, bàn giao",
        "target_roles": ["COMPANY_ADMIN"],
    },
    {
        "key": "project_variations",
        "name": "Quản lý Phụ lục phát sinh tăng / giảm (+/-)",
        "category": "COMPANY_FINANCE_CRM",
        "description": "Ghi nhận minh bạch các hạng mục phát sinh, trạng thái chủ nhà duyệt và tự cộng vào tổng hợp đồng",
        "target_roles": ["COMPANY_ADMIN"],
    },
    {
        "key": "export_finance_csv",
        "name": "Xuất bảng tính Sổ Thu – Chi ra file Excel",
        "category": "COMPANY_FINANCE_CRM",
        "description": "Tải bảng kê chi tiết thu chi từng công trình để đối soát với kế toán và chủ nhà",
        "target_roles": ["COMPANY_ADMIN"],
    },

    # 4. Kho Đơn giá & Vật phẩm riêng của Công ty
    {
        "key": "custom_company_pricing",
        "name": "Quản lý bảng Đơn giá dự toán riêng của Công ty",
        "category": "COMPANY_CATALOG_PRICING",
        "description": "Tự thêm, sửa đơn giá xây thô, hoàn thiện, sơn nước riêng (tự dùng giá chuẩn nếu chưa tạo riêng)",
        "target_roles": ["COMPANY_ADMIN"],
    },
    {
        "key": "custom_company_catalog",
        "name": "Thêm Vật phẩm 3D & Mặt tiền riêng của Công ty",
        "category": "COMPANY_CATALOG_PRICING",
        "description": "Tự quản lý danh mục đồ nội thất, vật liệu hoặc mặt tiền đặc trưng của công ty",
        "target_roles": ["COMPANY_ADMIN"],
    },
]

MASTER_QUOTA_CATALOG: List[Dict[str, Any]] = [
    {
        "key": "max_designs",
        "name": "Số thiết kế 3D tối đa được lưu",
        "unit": "thiết kế",
        "target_roles": ["USER", "COMPANY_ADMIN"],
        "description": "Nhập -1 nếu không giới hạn số lượng thiết kế 3D",
    },
    {
        "key": "max_projects",
        "name": "Số công trình thi công tối đa",
        "unit": "công trình",
        "target_roles": ["COMPANY_ADMIN"],
        "description": "Tổng số công trình đang quản lý của công ty (-1 = không giới hạn)",
    },
    {
        "key": "max_contacts",
        "name": "Số liên hệ trong Danh bạ",
        "unit": "liên hệ",
        "target_roles": ["COMPANY_ADMIN"],
        "description": "Bao gồm Khách hàng, Nhà cung cấp và Đội thợ (-1 = không giới hạn)",
    },
    {
        "key": "daily_ai_renders",
        "name": "Lượt AI ghép ảnh khu đất thật / ngày",
        "unit": "lượt/ngày",
        "target_roles": ["USER", "COMPANY_ADMIN"],
        "description": "Số lần AI tạo ảnh phối cảnh ghép vào ảnh đất thật mỗi ngày (-1 = không giới hạn)",
    },
    {
        "key": "max_custom_pricing_items",
        "name": "Số hạng mục Đơn giá dự toán riêng",
        "unit": "hạng mục",
        "target_roles": ["COMPANY_ADMIN"],
        "description": "Số đơn giá riêng Công ty được thêm/sửa (-1 = không giới hạn)",
    },
    {
        "key": "max_custom_catalog_items",
        "name": "Số Vật phẩm 3D & Mặt tiền riêng",
        "unit": "vật phẩm",
        "target_roles": ["COMPANY_ADMIN"],
        "description": "Số vật phẩm riêng Công ty được tạo (-1 = không giới hạn)",
    },
]

ALL_FEATURE_KEYS: List[str] = [f["key"] for f in MASTER_FEATURE_CATALOG]

DEFAULT_PLANS_SEED: List[Dict[str, Any]] = [
    {
        "code": "USER_FREE",
        "name": "Chủ nhà Miễn phí",
        "description": "Dành cho chủ nhà cá nhân trải nghiệm thiết kế 3D và phác thảo ý tưởng cơ bản",
        "target_role": "USER",
        "billing_cycle": "LIFETIME",
        "price": 0.0,
        "yearly_discount_percent": 0,
        "features": ["ai_house_generator", "ai_chat_architect", "ai_land_composite"],
        "quotas": {
            "max_designs": 5,
            "max_projects": 0,
            "max_contacts": 0,
            "daily_ai_renders": 3,
            "max_custom_pricing_items": 0,
            "max_custom_catalog_items": 0,
        },
        "is_active": True,
        "is_featured": False,
        "order_index": 1,
    },
    {
        "code": "USER_PRO",
        "name": "Chủ nhà Pro",
        "description": "Mở khóa thiết kế đất méo thông minh, kho mặt tiền & nội thất PRO và nhiều lượt ghép ảnh đất thật",
        "target_role": "USER",
        "billing_cycle": "MONTHLY",
        "price": 199000.0,
        "yearly_discount_percent": 20,
        "features": [
            "ai_house_generator",
            "ai_chat_architect",
            "ai_land_composite",
            "irregular_lot_solver",
            "premium_catalog_assets",
        ],
        "quotas": {
            "max_designs": 30,
            "max_projects": 0,
            "max_contacts": 0,
            "daily_ai_renders": 15,
            "max_custom_pricing_items": 0,
            "max_custom_catalog_items": 0,
        },
        "is_active": True,
        "is_featured": True,
        "order_index": 2,
    },
    {
        "code": "COMPANY_STARTER",
        "name": "Nhà thầu Khởi đầu (Starter)",
        "description": "Phù hợp đội thợ & công ty nhỏ: quản lý 3 công trình, danh bạ khách/NCC, timeline mốc chuẩn, sổ thu-chi và đơn giá riêng cơ bản",
        "target_role": "COMPANY_ADMIN",
        "billing_cycle": "MONTHLY",
        "price": 490000.0,
        "yearly_discount_percent": 15,
        "features": [
            "ai_house_generator",
            "ai_chat_architect",
            "ai_land_composite",
            "irregular_lot_solver",
            "premium_catalog_assets",
            "project_management",
            "milestone_smart_timeline",
            "project_3d_link",
            "project_multi_suppliers",
            "milestone_evidence_photos",
            "client_progress_portal",
            "my_contacts_crm",
            "project_finance_ledger",
            "project_variations",
            "custom_company_pricing",
        ],
        "quotas": {
            "max_designs": 20,
            "max_projects": 5,
            "max_contacts": 80,
            "daily_ai_renders": 10,
            "max_custom_pricing_items": 20,
            "max_custom_catalog_items": 5,
        },
        "is_active": True,
        "is_featured": False,
        "order_index": 10,
    },
    {
        "code": "COMPANY_PRO",
        "name": "Nhà thầu Chuyên nghiệp (Pro)",
        "description": "Quản lý tới 25 công trình song song, 100 thiết kế 3D, xuất sổ thu-chi Excel/CSV, phiếu thu 1 chạm theo mốc & bộ đơn giá riêng",
        "target_role": "COMPANY_ADMIN",
        "billing_cycle": "MONTHLY",
        "price": 1290000.0,
        "yearly_discount_percent": 20,
        "features": list(ALL_FEATURE_KEYS),
        "quotas": {
            "max_designs": 100,
            "max_projects": 25,
            "max_contacts": 500,
            "daily_ai_renders": 30,
            "max_custom_pricing_items": 80,
            "max_custom_catalog_items": 60,
        },
        "is_active": True,
        "is_featured": True,
        "order_index": 11,
    },
    {
        "code": "COMPANY_ENTERPRISE",
        "name": "Doanh nghiệp Không giới hạn (Enterprise)",
        "description": "Không giới hạn công trình, thiết kế 3D, danh bạ, đơn giá riêng và mở toàn bộ tính năng cao cấp",
        "target_role": "COMPANY_ADMIN",
        "billing_cycle": "YEARLY",
        "price": 2990000.0,
        "yearly_discount_percent": 20,
        "features": list(ALL_FEATURE_KEYS),
        "quotas": {
            "max_designs": -1,
            "max_projects": -1,
            "max_contacts": -1,
            "daily_ai_renders": -1,
            "max_custom_pricing_items": -1,
            "max_custom_catalog_items": -1,
        },
        "is_active": True,
        "is_featured": False,
        "order_index": 12,
    },
]


def seed_default_plans(db: Session) -> int:
    """Khởi tạo các gói dịch vụ mặc định nếu chưa tồn tại (idempotent, không ghi đè chỉnh sửa của Admin)."""
    created = 0
    for row in DEFAULT_PLANS_SEED:
        existing = db.query(Plan).filter(Plan.code == row["code"]).first()
        if existing:
            continue
        db.add(
            Plan(
                code=row["code"],
                name=row["name"],
                description=row["description"],
                target_role=row["target_role"],
                billing_cycle=row["billing_cycle"],
                price=row["price"],
                yearly_discount_percent=row["yearly_discount_percent"],
                features=list(row["features"]),
                quotas=dict(row["quotas"]),
                is_active=row["is_active"],
                is_featured=row["is_featured"],
                order_index=row["order_index"],
            )
        )
        created += 1
    if created > 0:
        db.commit()
    return created


def compute_user_usage(db: Session, user: User) -> Dict[str, int]:
    """Đếm số lượng thực tế user / company đã sử dụng để so với hạn mức của gói."""
    uid_str = str(user.id)
    today_start = datetime.datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)

    designs_count = (
        db.query(func.count(HouseDesign.id))
        .filter(HouseDesign.user_id == uid_str, HouseDesign.status != "draft")
        .scalar()
        or 0
    )
    projects_count = (
        db.query(func.count(ConstructionProject.id))
        .filter(
            ConstructionProject.owner_company_id == uid_str,
            ConstructionProject.deleted_at.is_(None),
        )
        .scalar()
        or 0
    )
    contacts_count = (
        db.query(func.count(MyContact.id))
        .filter(
            MyContact.owner_company_id == uid_str,
            MyContact.deleted_at.is_(None),
        )
        .scalar()
        or 0
    )
    custom_pricing_count = (
        db.query(func.count(PricingMaterial.id))
        .filter(PricingMaterial.owner_company_id == uid_str)
        .scalar()
        or 0
    )
    custom_catalog_count = (
        db.query(func.count(CatalogAsset.id))
        .filter(CatalogAsset.owner_company_id == uid_str)
        .scalar()
        or 0
    )
    daily_ai_renders_count = (
        db.query(func.count(AICallLog.id))
        .filter(
            AICallLog.user_id == uid_str,
            AICallLog.stage == "land_composite",
            AICallLog.created_at >= today_start,
        )
        .scalar()
        or 0
    )

    return {
        "max_designs": int(designs_count),
        "max_projects": int(projects_count),
        "max_contacts": int(contacts_count),
        "daily_ai_renders": int(daily_ai_renders_count),
        "max_custom_pricing_items": int(custom_pricing_count),
        "max_custom_catalog_items": int(custom_catalog_count),
    }


def get_active_subscription(db: Session, user_id) -> Optional[Subscription]:
    now = datetime.datetime.utcnow()
    sub = (
        db.query(Subscription)
        .filter(
            Subscription.user_id == user_id,
            Subscription.status == "ACTIVE",
            Subscription.deleted_at.is_(None),
        )
        .order_by(Subscription.updated_at.desc())
        .first()
    )
    if sub and sub.end_date and sub.end_date < now:
        sub.status = "EXPIRED"
        db.commit()
        return None
    return sub


def get_user_effective_permissions(db: Session, user: User) -> Dict[str, Any]:
    """Tính toán toàn bộ quyền hiệu lực (features + quotas + usage) cho 1 tài khoản."""
    usage = compute_user_usage(db, user)

    # 1. ADMIN tổng: toàn quyền, không giới hạn
    if user.role == "ADMIN":
        return {
            "plan_id": None,
            "plan_code": "SYSTEM_ADMIN",
            "plan_name": "Quản trị hệ thống (Không giới hạn)",
            "status": "ACTIVE",
            "end_date": None,
            "features": list(ALL_FEATURE_KEYS),
            "quotas": {q["key"]: -1 for q in MASTER_QUOTA_CATALOG},
            "usage": usage,
            "is_unlimited": True,
        }

    # 2. Kiểm tra subscription đang ACTIVE
    active_sub = get_active_subscription(db, user.id)
    if active_sub and active_sub.plan and active_sub.plan.deleted_at is None:
        base_features = set(active_sub.plan.features or [])
        extra = set(active_sub.extra_features or [])
        blocked = set(active_sub.blocked_features or [])
        effective_features = sorted((base_features | extra) - blocked)

        effective_quotas = dict(active_sub.plan.quotas or {})
        if active_sub.custom_quotas:
            for k, v in active_sub.custom_quotas.items():
                if v is not None:
                    effective_quotas[k] = v

        return {
            "plan_id": str(active_sub.plan.id),
            "plan_code": active_sub.plan.code,
            "plan_name": active_sub.plan.name,
            "status": active_sub.status,
            "end_date": active_sub.end_date,
            "features": effective_features,
            "quotas": effective_quotas,
            "usage": usage,
            "is_unlimited": False,
        }

    # 3. Chưa có subscription riêng -> Fallback theo role & user.plan
    if user.role == "COMPANY_ADMIN":
        fallback_code = "COMPANY_PRO" if (user.plan or "").lower() == "pro" else "COMPANY_STARTER"
    else:
        fallback_code = "USER_PRO" if (user.plan or "").lower() == "pro" else "USER_FREE"

    plan = (
        db.query(Plan)
        .filter(Plan.code == fallback_code, Plan.deleted_at.is_(None))
        .first()
    )
    if plan:
        return {
            "plan_id": str(plan.id),
            "plan_code": plan.code,
            "plan_name": plan.name,
            "status": "DEFAULT",
            "end_date": None,
            "features": list(plan.features or []),
            "quotas": dict(plan.quotas or {}),
            "usage": usage,
            "is_unlimited": False,
        }

    # Hard fallback nếu DB chưa seed plans
    seed_match = next((p for p in DEFAULT_PLANS_SEED if p["code"] == fallback_code), DEFAULT_PLANS_SEED[0])
    return {
        "plan_id": None,
        "plan_code": seed_match["code"],
        "plan_name": seed_match["name"],
        "status": "DEFAULT",
        "end_date": None,
        "features": list(seed_match["features"]),
        "quotas": dict(seed_match["quotas"]),
        "usage": usage,
        "is_unlimited": False,
    }


def require_feature(db: Session, user: User, feature_key: str, friendly_name: str = "") -> Dict[str, Any]:
    """Kiểm tra tính năng có được bật trong gói hiệu lực của user không; nếu không thì báo lỗi rõ ràng."""
    perms = get_user_effective_permissions(db, user)
    if perms["is_unlimited"] or feature_key in perms["features"]:
        return perms
    label = friendly_name or next(
        (f["name"] for f in MASTER_FEATURE_CATALOG if f["key"] == feature_key),
        feature_key,
    )
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail=(
            f'Gói hiện tại ("{perms["plan_name"]}") chưa mở tính năng "{label}". '
            "Vui lòng liên hệ Quản trị hệ thống để nâng cấp gói dịch vụ."
        ),
    )


def require_quota(
    db: Session,
    user: User,
    quota_key: str,
    friendly_unit: str = "mục",
    current_override: Optional[int] = None,
) -> Dict[str, Any]:
    """Kiểm tra hạn mức số lượng (VD max_projects, max_designs, max_contacts...). -1 = không giới hạn."""
    perms = get_user_effective_permissions(db, user)
    if perms["is_unlimited"]:
        return perms
    limit = perms["quotas"].get(quota_key, -1)
    if limit is None or int(limit) < 0:
        return perms
    current = current_override if current_override is not None else int(perms["usage"].get(quota_key, 0))
    if current >= int(limit):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                f'Bạn đã đạt hạn mức {current}/{int(limit)} {friendly_unit} của gói "{perms["plan_name"]}". '
                "Vui lòng liên hệ Quản trị hệ thống để nâng cấp gói hoặc mở thêm hạn mức."
            ),
        )
    return perms
