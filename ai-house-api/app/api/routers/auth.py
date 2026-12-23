import datetime
import secrets
from fastapi import APIRouter, Depends, HTTPException, status
import httpx
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import settings
from app.core.security import create_access_token, get_password_hash, verify_password
from app.db.session import get_db
from app.models.user import User
from app.schemas.admin import GoogleAuthRequest, LoginRequest, RegisterRequest, TokenResponse, UserOut
from app.services.telegram_notify import notify_new_user_registration

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.get("/config")
def get_auth_config():
    """Trả về Google Client ID public để Frontend tự khởi tạo nút Đăng nhập/Đăng ký bằng Gmail."""
    return {
        "google_client_id": (settings.GOOGLE_CLIENT_ID or "").strip(),
    }


@router.post("/register", response_model=TokenResponse)
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=400, detail="Email này đã được đăng ký.")

    user = User(
        role="USER",
        full_name=payload.full_name.strip(),
        username=email.split("@")[0],
        email=email,
        password_hash=get_password_hash(payload.password),
        phone_number=payload.phone_number,
        company_name=payload.company_name,
        plan="free",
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

    notify_new_user_registration(
        full_name=user.full_name,
        email=user.email,
        phone_number=user.phone_number,
        method="Email & Mật khẩu",
    )

    token = create_access_token(subject=str(user.id), role=user.role)
    return TokenResponse(access_token=token, user=UserOut.model_validate(user))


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
    user = db.query(User).filter(User.email == email, User.deleted_at.is_(None)).first()
    is_new_user = False

    if not user:
        is_new_user = True
        username = email.split("@")[0]
        if db.query(User).filter(User.username == username).first():
            username = f"{username}_{int(datetime.datetime.utcnow().timestamp()) % 10000}"
        user = User(
            role="USER",
            full_name=full_name,
            username=username,
            email=email,
            password_hash=get_password_hash(secrets.token_urlsafe(24)),
            plan="free",
            is_active=True,
            created_at=datetime.datetime.utcnow(),
            updated_at=datetime.datetime.utcnow(),
        )
        db.add(user)
        db.commit()
        db.refresh(user)
    elif not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Tài khoản đang bị tạm khóa.")

    if is_new_user:
        notify_new_user_registration(
            full_name=user.full_name,
            email=user.email,
            phone_number=user.phone_number,
            method="Google (Gmail)",
        )

    token = create_access_token(subject=str(user.id), role=user.role)
    return TokenResponse(access_token=token, user=UserOut.model_validate(user))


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
