import datetime
from pathlib import Path
import secrets
import uuid
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
import httpx
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import settings
from app.core.security import create_access_token, get_password_hash, verify_password
from app.db.session import get_db
from app.models.ai_call_log import AICallLog
from app.models.design_engagement import DesignLike
from app.models.house_design import HouseDesign
from app.models.house_template import HouseTemplate
from app.models.plan import Plan, Subscription
from app.models.user import User
from app.schemas.admin import (
    ChangePasswordRequest,
    GoogleAuthRequest,
    LoginRequest,
    ProfileUpdateRequest,
    RegisterRequest,
    TokenResponse,
    UserOut,
)
from app.services.plan_service import seed_default_plans
from app.services.telegram_notify import notify_new_user_registration

router = APIRouter(prefix="/auth", tags=["Authentication"])
AVATAR_UPLOAD_DIR = Path(__file__).resolve().parent.parent.parent.parent / "static" / "uploads" / "avatars"
AVATAR_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
ALLOWED_AVATAR_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif"}


@router.get("/config")
def get_auth_config():
    """Trả về Google Client ID public để Frontend tự khởi tạo nút Đăng nhập/Đăng ký bằng Gmail."""
    return {
        "google_client_id": (settings.GOOGLE_CLIENT_ID or "").strip(),
    }


def _grant_company_pro_30d_trial(db: Session, user: User) -> tuple[str, datetime.datetime]:
    """Tự động kích hoạt gói dùng thử miễn phí 30 ngày COMPANY_PRO cho nhà thầu mới đăng ký."""
    pro_plan = (
        db.query(Plan)
        .filter(Plan.code == "COMPANY_PRO", Plan.deleted_at.is_(None))
        .first()
    )
    if not pro_plan:
        seed_default_plans(db)
        pro_plan = (
            db.query(Plan)
            .filter(Plan.code == "COMPANY_PRO", Plan.deleted_at.is_(None))
            .first()
        )
    now = datetime.datetime.utcnow()
    end_dt = now + datetime.timedelta(days=30)
    if pro_plan:
        sub = Subscription(
            user_id=user.id,
            plan_id=pro_plan.id,
            status="ACTIVE",
            start_date=now,
            end_date=end_dt,
            assigned_by="SYSTEM_AUTO",
            admin_note="Ưu đãi dùng thử miễn phí 30 ngày gói Nhà thầu Chuyên nghiệp khi đăng ký mới",
            extra_features=[],
            blocked_features=[],
            custom_quotas={},
        )
        db.add(sub)
        db.commit()
        return pro_plan.name, end_dt
    return "Nhà thầu Chuyên nghiệp (Pro)", end_dt


@router.post("/register", response_model=TokenResponse)
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=400, detail="Email này đã được đăng ký.")

    is_contractor = (payload.account_type or "user").strip().lower() == "contractor"
    assigned_role = "COMPANY_ADMIN" if is_contractor else "USER"

    user = User(
        role=assigned_role,
        full_name=payload.full_name.strip(),
        username=email.split("@")[0],
        email=email,
        password_hash=get_password_hash(payload.password),
        phone_number=(payload.phone_number or "").strip() or None,
        company_name=(payload.company_name or "").strip() or None,
        plan="company_pro_trial" if is_contractor else "free",
        is_active=True,
        created_at=datetime.datetime.utcnow(),
        updated_at=datetime.datetime.utcnow(),
    )
    # Ensure unique username if duplicated
    if db.query(User).filter(User.username == user.username).first():
        user.username = f"{user.username}_{int(datetime.datetime.utcnow().timestamp()) % 10000}"

    db.add(user)
    db.commit()
    db.refresh(user)

    trial_plan_name = None
    trial_ends_at = None
    trial_summary = None
    if is_contractor:
        trial_plan_name, trial_ends_at = _grant_company_pro_30d_trial(db, user)
        end_vn = (trial_ends_at + datetime.timedelta(hours=7)).strftime("%d/%m/%Y")
        trial_summary = f"Dùng thử miễn phí 30 ngày {trial_plan_name} (đến {end_vn})"

    notify_new_user_registration(
        full_name=user.full_name,
        email=user.email,
        phone_number=user.phone_number,
        method="Email & Mật khẩu",
        account_type="contractor" if is_contractor else "user",
        company_name=user.company_name,
        trial_summary=trial_summary,
    )

    token = create_access_token(subject=str(user.id), role=user.role)
    return TokenResponse(
        access_token=token,
        user=UserOut.model_validate(user),
        is_new_contractor_trial=is_contractor,
        trial_plan_name=trial_plan_name,
        trial_ends_at=trial_ends_at,
    )


@router.post("/google", response_model=TokenResponse)
def google_auth(payload: GoogleAuthRequest, db: Session = Depends(get_db)):
    """Xác thực Google ID Token (Gmail): tự tạo tài khoản mới nếu chưa có & bắn thông báo Telegram."""
    try:
        resp = httpx.get(
            "https://oauth2.googleapis.com/tokeninfo",
            params={"id_token": payload.id_token},
            timeout=10.0,
        )
    except Exception:
        raise HTTPException(status_code=502, detail="Không thể kết nối máy chủ xác thực Google.")

    if resp.status_code != 200:
        raise HTTPException(status_code=401, detail="Phiên xác thực Google không hợp lệ hoặc đã hết hạn.")

    info = resp.json()
    expected_client_id = (settings.GOOGLE_CLIENT_ID or "").strip()
    if expected_client_id and info.get("aud") != expected_client_id:
        raise HTTPException(status_code=401, detail="Google Client ID không khớp với cấu hình hệ thống.")

    email = (info.get("email") or "").strip().lower()
    email_verified = str(info.get("email_verified", "")).lower() in {"true", "1"}
    if not email or not email_verified:
        raise HTTPException(status_code=400, detail="Tài khoản Gmail chưa được Google xác minh email.")

    full_name = (info.get("name") or email.split("@")[0]).strip()
    picture = (info.get("picture") or "").strip() or None
    user = db.query(User).filter(User.email == email, User.deleted_at.is_(None)).first()
    is_new_user = False
    is_contractor_signup = (payload.account_type or "user").strip().lower() == "contractor"
    trial_plan_name = None
    trial_ends_at = None
    trial_summary = None

    if not user:
        is_new_user = True
        username = email.split("@")[0]
        if db.query(User).filter(User.username == username).first():
            username = f"{username}_{int(datetime.datetime.utcnow().timestamp()) % 10000}"
        user = User(
            role="COMPANY_ADMIN" if is_contractor_signup else "USER",
            full_name=full_name,
            username=username,
            email=email,
            avatar_url=picture,
            phone_number=(payload.phone_number or "").strip() or None,
            company_name=(payload.company_name or "").strip() or None,
            password_hash=get_password_hash(secrets.token_urlsafe(24)),
            plan="company_pro_trial" if is_contractor_signup else "free",
            is_active=True,
            created_at=datetime.datetime.utcnow(),
            updated_at=datetime.datetime.utcnow(),
        )
        db.add(user)
        db.commit()
        db.refresh(user)
        if is_contractor_signup:
            trial_plan_name, trial_ends_at = _grant_company_pro_30d_trial(db, user)
            end_vn = (trial_ends_at + datetime.timedelta(hours=7)).strftime("%d/%m/%Y")
            trial_summary = f"Dùng thử miễn phí 30 ngày {trial_plan_name} (đến {end_vn})"
    else:
        if not user.is_active:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Tài khoản đang bị tạm khóa.")
        if picture and not user.avatar_url:
            user.avatar_url = picture
            db.commit()
            db.refresh(user)

    if is_new_user:
        notify_new_user_registration(
            full_name=user.full_name,
            email=user.email,
            phone_number=user.phone_number,
            method="Google (Gmail)",
            account_type="contractor" if is_contractor_signup else "user",
            company_name=user.company_name,
            trial_summary=trial_summary,
        )

    token = create_access_token(subject=str(user.id), role=user.role)
    return TokenResponse(
        access_token=token,
        user=UserOut.model_validate(user),
        is_new_contractor_trial=bool(is_new_user and is_contractor_signup),
        trial_plan_name=trial_plan_name,
        trial_ends_at=trial_ends_at,
    )


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    ident = payload.identifier.strip().lower()
    user = (
        db.query(User)
        .filter(User.deleted_at.is_(None), or_(User.email == ident, User.username == ident))
        .first()
    )
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Email/tên đăng nhập hoặc mật khẩu không đúng.",
        )
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Tài khoản đang bị tạm khóa.")

    token = create_access_token(subject=str(user.id), role=user.role)
    return TokenResponse(access_token=token, user=UserOut.model_validate(user))


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return UserOut.model_validate(current_user)


@router.patch("/me", response_model=UserOut)
def update_my_profile(
    payload: ProfileUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.full_name is not None and payload.full_name.strip():
        current_user.full_name = payload.full_name.strip()
    if payload.phone_number is not None:
        current_user.phone_number = payload.phone_number.strip() or None
    if payload.address is not None:
        current_user.address = payload.address.strip() or None
    if payload.company_name is not None:
        current_user.company_name = payload.company_name.strip() or None
    if payload.bio is not None:
        current_user.bio = payload.bio.strip() or None
    if payload.avatar_url is not None:
        current_user.avatar_url = payload.avatar_url.strip() or None
    current_user.updated_at = datetime.datetime.utcnow()
    db.commit()
    db.refresh(current_user)
    return UserOut.model_validate(current_user)


@router.post("/me/avatar", response_model=UserOut)
async def upload_my_avatar(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ext = Path(file.filename or "avatar.jpg").suffix.lower()
    if ext not in ALLOWED_AVATAR_EXTS:
        raise HTTPException(status_code=400, detail="Chỉ hỗ trợ ảnh JPG, PNG, WEBP hoặc GIF.")

    content = await file.read()
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Ảnh đại diện vượt quá giới hạn 5MB.")

    AVATAR_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    ts = int(datetime.datetime.utcnow().timestamp())
    filename = f"avatar_{str(current_user.id)[:8]}_{ts}{ext}"
    (AVATAR_UPLOAD_DIR / filename).write_bytes(content)

    current_user.avatar_url = f"/static/uploads/avatars/{filename}"
    current_user.updated_at = datetime.datetime.utcnow()
    db.commit()
    db.refresh(current_user)
    return UserOut.model_validate(current_user)


@router.post("/me/change-password")
def change_my_password(
    payload: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Mật khẩu hiện tại không chính xác.")
    if payload.new_password == payload.current_password:
        raise HTTPException(status_code=400, detail="Mật khẩu mới không được trùng mật khẩu hiện tại.")

    current_user.password_hash = get_password_hash(payload.new_password)
    current_user.updated_at = datetime.datetime.utcnow()
    db.commit()
    return {"ok": True, "message": "Đổi mật khẩu thành công."}


@router.post("/me/claim-guest")
def claim_guest_designs(
    payload: dict,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Gom toàn bộ thiết kế & lịch sử AI của trình duyệt khách (fingerprint) vào tài khoản khi người dùng đăng nhập/đăng ký."""
    guest_id = str((payload or {}).get("guest_session_id") or "").strip()
    if not guest_id or len(guest_id) < 6:
        return {"claimed_designs": 0, "claimed_logs": 0}

    uid_str = str(current_user.id)
    claimed_designs = (
        db.query(HouseDesign)
        .filter(HouseDesign.guest_session_id == guest_id, HouseDesign.user_id.is_(None))
        .update(
            {
                HouseDesign.user_id: uid_str,
                HouseDesign.author_name: current_user.full_name,
            },
            synchronize_session=False,
        )
    )
    claimed_logs = (
        db.query(AICallLog)
        .filter(AICallLog.guest_session_id == guest_id, AICallLog.user_id.is_(None))
        .update({AICallLog.user_id: uid_str}, synchronize_session=False)
    )
    db.commit()
    return {"claimed_designs": int(claimed_designs or 0), "claimed_logs": int(claimed_logs or 0)}


@router.get("/me/designs")
def list_my_and_liked_designs(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    uid_str = str(current_user.id)
    owned_rows = (
        db.query(HouseDesign)
        .filter(HouseDesign.user_id == uid_str)
        .order_by(HouseDesign.updated_at.desc())
        .limit(100)
        .all()
    )

    def _serialize_design(d: HouseDesign, design_key: str | None = None, is_template: bool = False):
        cfg = d.config_json or {}
        specs = f"{cfg.get('landWidth', 5)}×{cfg.get('landDepth', 15)}m • {cfg.get('floors', 2)} tầng • {cfg.get('bedrooms', 3)} PN"
        return {
            "id": str(d.id),
            "design_key": design_key or str(d.id),
            "name": d.name,
            "author_name": d.author_name or current_user.full_name,
            "specs_label": specs,
            "status": d.status,
            "is_public": bool(d.is_public),
            "is_template": is_template,
            "view_count": d.view_count or 0,
            "like_count": d.like_count or 0,
            "thumbnail_url": d.thumbnail_url or d.composite_image_url,
            "updated_at": d.updated_at.isoformat() if d.updated_at else None,
        }

    my_designs = [_serialize_design(d) for d in owned_rows]

    like_rows = (
        db.query(DesignLike)
        .filter(DesignLike.user_id == current_user.id)
        .order_by(DesignLike.created_at.desc())
        .limit(100)
        .all()
    )

    liked_designs = []
    for lk in like_rows:
        key = lk.design_key
        if key.startswith("tpl-"):
            slug = key[4:]
            tpl = db.query(HouseTemplate).filter(HouseTemplate.slug == slug).first()
            if tpl:
                liked_designs.append(
                    {
                        "id": str(tpl.id),
                        "design_key": key,
                        "name": tpl.name,
                        "author_name": "Ngôi Nhà Số",
                        "specs_label": tpl.specs_label or "",
                        "status": "published",
                        "is_public": True,
                        "is_template": True,
                        "view_count": tpl.view_count or 0,
                        "like_count": db.query(DesignLike).filter(DesignLike.design_key == key).count(),
                        "thumbnail_url": tpl.thumbnail_url,
                        "updated_at": lk.created_at.isoformat() if lk.created_at else None,
                    }
                )
        else:
            try:
                design_uuid = uuid.UUID(key)
            except ValueError:
                continue
            d = db.query(HouseDesign).filter(HouseDesign.id == design_uuid).first()
            if d:
                liked_designs.append(_serialize_design(d, design_key=key))

    return {
        "my_designs": my_designs,
        "liked_designs": liked_designs,
    }
