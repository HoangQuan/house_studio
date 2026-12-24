import datetime
import uuid
from sqlalchemy import Boolean, Column, DateTime, String, Text
from sqlalchemy.dialects.postgresql import UUID
from app.db.base import Base


class User(Base):
    """
    Bảng người dùng theo chuẩn lms_api:
    - role: 'ADMIN' (quản trị hệ thống) | 'COMPANY_ADMIN' (quản trị công ty/đối tác) | 'USER' (chủ nhà)
    - plan: 'free' | 'pro'
    """

    __tablename__ = "users"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    role = Column(String(32), nullable=False, default="USER", server_default="USER", index=True)
    full_name = Column(String(200), nullable=False)
    username = Column(String(100), unique=True, index=True, nullable=True)
    email = Column(String(255), unique=True, index=True, nullable=False)
    password_hash = Column(String(255), nullable=False)
    phone_number = Column(String(40), nullable=True)
    address = Column(String(300), nullable=True)
    avatar_url = Column(Text, nullable=True)
    company_name = Column(String(200), nullable=True)
    plan = Column(String(32), nullable=False, default="free", server_default="free")
    is_active = Column(Boolean, nullable=False, default=True, server_default="true", index=True)
    bio = Column(Text, nullable=True)

    created_at = Column(DateTime, default=datetime.datetime.utcnow, nullable=False, index=True)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow, nullable=False)
    deleted_at = Column(DateTime, nullable=True)
