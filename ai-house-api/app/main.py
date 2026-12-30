import logging
import shutil
from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app.api.routers import admin, ai, auth, catalog, company, designs, muse_jobs, plans, templates
from app.core.config import settings
from app.db.base import Base
from app.db.session import SessionLocal, engine
import app.models  # noqa: F401 — ensure all SQLAlchemy models are registered before create_all
from app.services.plan_service import seed_default_plans
from app.services.seed_catalog import seed_all_data

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger(__name__)

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"
STATIC_DIR.mkdir(parents=True, exist_ok=True)
_LEGACY_APP_UPLOADS = Path(__file__).resolve().parent / "static" / "uploads"
if _LEGACY_APP_UPLOADS.exists():
    for _src in _LEGACY_APP_UPLOADS.rglob("*"):
        if _src.is_file():
            _rel = _src.relative_to(_LEGACY_APP_UPLOADS)
            _dst = STATIC_DIR / "uploads" / _rel
            _dst.parent.mkdir(parents=True, exist_ok=True)
            if not _dst.exists():
                shutil.copy2(_src, _dst)


def _ensure_incremental_columns() -> None:
    """Tự động bổ sung các cột mới vào bảng cũ (idempotent) phòng trường hợp chưa chạy `alembic upgrade head`."""
    stmts = [
        "ALTER TABLE house_designs ADD COLUMN IF NOT EXISTS view_count INTEGER NOT NULL DEFAULT 0",
        "ALTER TABLE house_designs ADD COLUMN IF NOT EXISTS like_count INTEGER NOT NULL DEFAULT 0",
        "ALTER TABLE house_designs ADD COLUMN IF NOT EXISTS author_name VARCHAR(200)",
        "ALTER TABLE house_designs ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT FALSE",
        "ALTER TABLE house_designs ADD COLUMN IF NOT EXISTS client_ip VARCHAR(64)",
        "ALTER TABLE ai_call_logs ADD COLUMN IF NOT EXISTS client_ip VARCHAR(64)",
        "CREATE INDEX IF NOT EXISTS ix_house_designs_is_public ON house_designs (is_public)",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS address VARCHAR(300)",
        "ALTER TABLE house_templates ADD COLUMN IF NOT EXISTS view_count INTEGER NOT NULL DEFAULT 0",
        "ALTER TABLE pricing_materials ADD COLUMN IF NOT EXISTS owner_company_id VARCHAR(120)",
        "ALTER TABLE catalog_assets ADD COLUMN IF NOT EXISTS pricing_material_id UUID",
        "ALTER TABLE catalog_assets ADD COLUMN IF NOT EXISTS unit_price DOUBLE PRECISION",
        "ALTER TABLE catalog_assets ADD COLUMN IF NOT EXISTS owner_company_id VARCHAR(120)",
        # Cho phép mỗi Company Admin ghi đè đơn giá theo cùng `code` với hệ thống (multi-tenant pricing)
        """
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'pricing_materials'::regclass
              AND conname = 'pricing_materials_code_key'
          ) THEN
            ALTER TABLE pricing_materials DROP CONSTRAINT pricing_materials_code_key;
          END IF;
        END $$;
        """,
        "DROP INDEX IF EXISTS ix_pricing_materials_code",
        "CREATE INDEX IF NOT EXISTS ix_pricing_materials_code ON pricing_materials (code)",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_pricing_materials_code_company ON pricing_materials (code, COALESCE(owner_company_id, ''))",
        "ALTER TABLE construction_projects ADD COLUMN IF NOT EXISTS design_url TEXT",
        "ALTER TABLE project_milestones ADD COLUMN IF NOT EXISTS payment_status VARCHAR(24) NOT NULL DEFAULT 'unpaid'",
        "ALTER TABLE construction_projects ADD COLUMN IF NOT EXISTS client_share_token VARCHAR(64)",
        "CREATE UNIQUE INDEX IF NOT EXISTS ix_construction_projects_client_share_token ON construction_projects (client_share_token) WHERE client_share_token IS NOT NULL",
        "ALTER TABLE house_designs ADD COLUMN IF NOT EXISTS composite_gallery_json JSONB NOT NULL DEFAULT '[]'::jsonb",
    ]
    with engine.begin() as conn:
        for sql in stmts:
            conn.execute(text(sql))


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        Base.metadata.create_all(bind=engine)
        _ensure_incremental_columns()
        db = SessionLocal()
        try:
            stats = seed_all_data(db, static_root=STATIC_DIR)
            plans_seeded = seed_default_plans(db)
            logger.info(
                "Seeder sẵn sàng: %s mẫu nhà, %s đồ vật/vật liệu, %s gói dịch vụ mới.",
                stats["preview_templates"],
                stats["preview_catalog"],
                plans_seeded,
            )
        finally:
            db.close()
    except Exception as exc:
        logger.warning("Không thể kết nối PostgreSQL khi khởi động (hãy kiểm tra POSTGRES_* trong .env): %s", exc)
    yield


app = FastAPI(
    title=settings.PROJECT_NAME,
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

app.include_router(auth.router, prefix=settings.API_V1_STR)
app.include_router(admin.router, prefix=settings.API_V1_STR)
app.include_router(plans.router, prefix=settings.API_V1_STR)
app.include_router(company.router, prefix=settings.API_V1_STR)
app.include_router(templates.router, prefix=settings.API_V1_STR)
app.include_router(catalog.router, prefix=settings.API_V1_STR)
app.include_router(designs.router, prefix=settings.API_V1_STR)
app.include_router(ai.router, prefix=settings.API_V1_STR)
app.include_router(muse_jobs.router, prefix=settings.API_V1_STR)


@app.get("/health")
def health():
    return {
        "status": "ok",
        "project": settings.PROJECT_NAME,
        "ai_provider": settings.AI_PROVIDER,
    }
