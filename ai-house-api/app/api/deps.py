from typing import Optional
from uuid import UUID
from fastapi import Depends, Header, HTTPException, status
from sqlalchemy.orm import Session

from app.core.security import decode_access_token
from app.db.session import get_db
from app.models.user import User


def get_current_user(
    authorization: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> User:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Vui lòng đăng nhập.")
    token = authorization.split(" ", 1)[1].strip()
    payload = decode_access_token(token)
    if not payload or not payload.get("sub"):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Phiên đăng nhập hết hạn hoặc không hợp lệ.")
    try:
        uid = UUID(str(payload["sub"]))
    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token không hợp lệ.")
    user = db.query(User).filter(User.id == uid, User.deleted_at.is_(None)).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Tài khoản đã bị khóa hoặc không tồn tại.")
    return user


def get_optional_current_user(
    authorization: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> Optional[User]:
    if not authorization or not authorization.lower().startswith("bearer "):
        return None
    token = authorization.split(" ", 1)[1].strip()
    payload = decode_access_token(token)
    if not payload or not payload.get("sub"):
        return None
    try:
        uid = UUID(str(payload["sub"]))
    except Exception:
        return None
    user = db.query(User).filter(User.id == uid, User.deleted_at.is_(None), User.is_active.is_(True)).first()
    return user


def require_admin(current_user: User = Depends(get_current_user)) -> User:
    """Chỉ ADMIN tổng mới có quyền truy cập trang & API quản trị hệ thống (/api/v1/admin/*)."""
    if current_user.role != "ADMIN":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Chỉ tài khoản ADMIN hệ thống mới có quyền truy cập chức năng quản trị này.",
        )
    return current_user


def require_company_or_admin(current_user: User = Depends(get_current_user)) -> User:
    """Dành cho Cổng Quản lý Công trình (/api/v1/company/*): chỉ COMPANY_ADMIN (dữ liệu riêng) và ADMIN."""
    if current_user.role not in ("ADMIN", "COMPANY_ADMIN"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Chỉ tài khoản COMPANY_ADMIN hoặc ADMIN mới có quyền truy cập Cổng Quản lý Công trình.",
        )
    return current_user


def require_super_admin(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role != "ADMIN":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Chỉ tài khoản ADMIN hệ thống mới có quyền cấu hình gói dịch vụ và phân quyền.",
        )
    return current_user
