import logging
import shutil
from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app.api.routers import admin, ai, auth, catalog, designs, muse_jobs, templates
from app.core.config import settings
from app.db.base import Base
from app.db.session import SessionLocal, engine
import app.models  # noqa: F401 — ensure all SQLAlchemy models are registered before create_all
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
            logger.info(
                "Seeder sẵn sàng: %s mẫu nhà, %s đồ vật/vật liệu (ảnh minh họa tại /static/previews).",
                stats["preview_templates"],
                stats["preview_catalog"],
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
