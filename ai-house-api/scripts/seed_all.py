"""
Standalone Seeder CLI cho AI Home Studio (PostgreSQL + Sinh ảnh minh họa).
Cách chạy:
  cd ai-house-api
  python -m scripts.seed_all               # Sinh ảnh + seed toàn bộ mẫu nhà & thư viện đồ vào PostgreSQL
  python -m scripts.seed_all --reset       # Cập nhật lại toàn bộ dữ liệu mẫu & ảnh nếu đã tồn tại
  python -m scripts.seed_all --generate-only # Chỉ sinh lại bộ ảnh minh họa SVG (không cần DB)
"""

import argparse
from pathlib import Path
import sys

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.services.preview_generator import generate_all_preview_svgs
from app.services.seed_catalog import DEFAULT_CATALOG_ASSETS, seed_all_data
from app.services.seed_templates import DEFAULT_TEMPLATES


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed AI Home Studio templates, catalog assets & preview images")
    parser.add_argument("--reset", action="store_true", help="Ghi đè cập nhật metadata của các mục đã có trong DB")
    parser.add_argument("--generate-only", action="store_true", help="Chỉ sinh bộ ảnh minh họa vào static/previews")
    args = parser.parse_args()

    static_root = ROOT_DIR / "static"

    if args.generate_only:
        counts = generate_all_preview_svgs(static_root, DEFAULT_TEMPLATES, DEFAULT_CATALOG_ASSETS)
        print(f"✓ Đã sinh {counts['templates']} ảnh mẫu nhà và {counts['catalog']} ảnh thư viện đồ tại {static_root / 'previews'}")
        return

    from app.db.base import Base
    from app.db.session import SessionLocal, engine
    import app.models  # noqa: F401

    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        stats = seed_all_data(db, static_root=static_root, overwrite=args.reset)
        print(
            f"✓ Seeder hoàn tất: {stats['preview_templates']} ảnh mẫu nhà, {stats['preview_catalog']} ảnh đồ vật/vật liệu | "
            f"DB cập nhật {stats['db_templates_seeded']} mẫu nhà & {stats['db_catalog_seeded']} mục thư viện."
        )
    finally:
        db.close()


if __name__ == "__main__":
    main()
