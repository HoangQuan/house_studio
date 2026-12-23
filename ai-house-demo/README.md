# AI Home Studio — Thiết kế nhà 3D, Mặt bằng 2D & Phối màu sơn cùng AI

Nền tảng thiết kế nhà 3D tương tác dành cho chủ nhà Việt Nam: chụp ảnh khu đất (hoặc vẽ dáng đất 2D), mô tả ý tưởng bằng tiếng Việt để Kiến trúc sư AI dựng ngay **mô hình 3D**, **mặt cắt từng tầng**, **đi dạo trong nhà 360°**, **kéo thả nội thất/tường/cầu thang/thang máy**, **phối màu & dự toán sơn Dulux / Jotun / Nippon**, **ghép phối cảnh thật lên ảnh đất** và **chia sẻ trang tham quan 3D chuẩn SEO**.

---

## 1. Cấu trúc dự án

```text
blueprint3d/
├── ai-house-demo/          # Frontend (React 18 + TypeScript + Vite 6 + Tailwind v4 + Three.js)
│   ├── public/static/previews/  # 62 ảnh minh họa mẫu nhà & thư viện đồ
│   └── src/
│       ├── components/     # HomePage (/), DesignDetailPage (/design/:id), House3DViewer, Floorplan2DViewer, LandPolygonEditor
│       ├── data/           # 10 mẫu nhà đẹp, bảng màu Dulux/Jotun/Nippon
│       ├── services/       # backendApi.ts, geminiService.ts
│       └── utils/          # seo.ts, roomLayout.ts, calculations.ts, storage.ts
└── ai-house-api/           # Backend bảo mật (FastAPI + PostgreSQL + SQLAlchemy 2 + Alembic + Muse AI + Gemini SDK)
    ├── alembic/            # Migration database PostgreSQL
    ├── scripts/seed_all.py # Bộ Seeder nạp 10 mẫu nhà & 52 đồ vật/cầu thang/tranh tường + sinh ảnh
    └── app/
        ├── models/         # house_templates, catalog_assets, house_designs, house_revisions, ai_call_logs, muse_jobs
        ├── services/       # muse_ai_service.py, gemini_ai_service.py, house_ai_service.py
        └── api/routers/    # /api/v1/templates, /catalog, /designs, /ai, /muse
```

---

## 2. Yêu cầu môi trường

- **Node.js** `>= 20` và `npm`
- **Python** `>= 3.11` (hoặc **Docker & Docker Compose** để chạy Backend + PostgreSQL 16 chỉ bằng 1 lệnh)
- **PostgreSQL 16** (nếu chạy Backend không dùng Docker)

---

## 3. Cách chạy nhanh (Khuyên dùng: Full-stack Frontend + Backend + PostgreSQL)

### Bước 1: Cấu hình & chạy Backend (`ai-house-api`)

```bash
cd /Users/hoangquan/projects/blueprint3d/ai-house-api
cp .env.example .env
```

Mở file `ai-house-api/.env` và điền thông tin AI của bạn:
- **`AI_PROVIDER`**:
  - `auto` *(mặc định)*: Ưu tiên **Muse AI** (nếu đã cấu hình `MUSE_ACCOUNTS` hoặc `MUSE_API_TOKEN`), lỗi tự động fallback sang **Gemini API**.
  - `muse`: Chỉ dùng cụm node Muse AI.
  - `gemini`: Chỉ dùng Gemini API (`GOOGLE_API_KEY`).
- **`GOOGLE_API_KEY`**: API key từ Google AI Studio (chỉ nằm ở server, **không lộ ra trình duyệt**).
- **`MUSE_ACCOUNTS`** *(tùy chọn)*: Mảng JSON nhiều node Muse AI để tự cân bằng tải & failover, ví dụ:
  ```env
  MUSE_ACCOUNTS='[{"base_url":"https://muse-001-api.trogiang.online","api_token":"your_token"}]'
  ```

#### Cách A — Chạy bằng Docker Compose (nhanh nhất, có sẵn PostgreSQL 16):
```bash
cd /Users/hoangquan/projects/blueprint3d/ai-house-api
docker compose up --build -d
```

#### Cách B — Chạy trực tiếp trên máy local (không dùng Docker):
```bash
cd /Users/hoangquan/projects/blueprint3d/ai-house-api
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt

# 1. Tạo database PostgreSQL (một lần duy nhất)
createdb ai_house_db

# 2. Chạy migration tạo bảng
alembic upgrade head

# 3. Chạy Seeder nạp 10 mẫu nhà + 52 đồ vật/cầu thang/tranh tường & sinh bộ ảnh minh họa
python -m scripts.seed_all

# 4. Khởi động FastAPI server tại cổng 8000
uvicorn app.main:app --reload --port 8000
```

Kiểm tra Backend đã chạy:
- Health check: `http://127.0.0.1:8000/health`
- Tài liệu API (Swagger UI): `http://127.0.0.1:8000/docs`
- Lịch sử gọi AI (`ai_call_logs`): `http://127.0.0.1:8000/api/v1/ai/logs`

---

### Bước 2: Chạy Frontend (`ai-house-demo`)

Mở một cửa sổ Terminal mới:
```bash
cd /Users/hoangquan/projects/blueprint3d/ai-house-demo
npm install
npm run dev
```

Mở trình duyệt tại **`http://localhost:5173/`**:
- **`/`** — Trang chủ giới thiệu chuẩn SEO & Thư viện 10 mẫu nhà đẹp.
- **`/studio`** — Trình thiết kế 3D AI Studio (tự động proxy `/api/v1` sang Backend `http://127.0.0.1:8000`, tự lưu bản nháp vào PostgreSQL sau mỗi 2.5s).
- **`/design/<id>`** — Trang chi tiết tham quan 3D chuẩn SEO để chia sẻ link cho người thân / nhà thầu (VD: `http://localhost:5173/design/tpl-tropical-curved-3f`).

> **Lưu ý khi chỉ muốn chạy thử Frontend (không cần bật Backend/PostgreSQL):**
> Bạn vẫn có thể chạy trực tiếp `cd ai-house-demo && npm run dev`. Hệ thống tự động dùng `localStorage` để lưu bản nháp/chia sẻ cục bộ và dùng bộ phân tích từ khóa Demo (hoặc gọi trực tiếp `VITE_GEMINI_API_KEY` trong `ai-house-demo/.env` nếu có). Khi triển khai Production, **hãy xóa `VITE_GEMINI_API_KEY` khỏi frontend** để mọi lệnh AI đi qua Backend bảo mật.

---

## 4. Các lệnh Seeder & Build Production

### Cập nhật lại dữ liệu mẫu & ảnh minh họa
```bash
cd /Users/hoangquan/projects/blueprint3d/ai-house-api
python -m scripts.seed_all --reset           # Cập nhật lại toàn bộ dữ liệu mẫu & ảnh trong DB
python -m scripts.seed_all --generate-only   # Chỉ sinh lại 62 ảnh SVG mà không cần kết nối DB
```

### Build Frontend cho Production
```bash
cd /Users/hoangquan/projects/blueprint3d/ai-house-demo
npm run build
# File tĩnh xuất ra thư mục: ai-house-demo/dist/
```

> Khi deploy SPA (`dist/`) lên Nginx / Vercel / Cloudflare Pages, nhớ cấu hình **SPA fallback** (`try_files $uri $uri/ /index.html;`) để các đường dẫn chuẩn SEO như `/studio` và `/design/:id` tải đúng khi người dùng mở link trực tiếp.
