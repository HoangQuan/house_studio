# AI Home Studio API (FastAPI + PostgreSQL + Muse AI + Gemini SDK)

Backend bảo mật cho **AI Home Studio**, được xây dựng theo cấu trúc chuẩn của `lms_api`:
- **PostgreSQL + SQLAlchemy 2 + Alembic** lưu trữ `house_templates`, `catalog_assets`, `house_designs`, `house_revisions` (mọi bản nháp & phiên bản) và `ai_call_logs` (toàn bộ lịch sử gọi AI, token, latency, lỗi).
- **Muse AI Multi-node Failover & Reply-To v2** (`muse_ai_service.py` + bảng `muse_jobs`).
- **Google Gemini SDK (`google-genai`)** chạy 100% trên server để bảo mật API Key.

## Chạy nhanh bằng Docker Compose
```bash
cp .env.example .env
# Điền GOOGLE_API_KEY và/hoặc MUSE_ACCOUNTS vào .env
docker compose up --build -d
```

## Chạy trực tiếp trên máy (Local Python)
```bash
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt

cp .env.example .env
createdb ai_house_db
alembic upgrade head
python -m scripts.seed_all
uvicorn app.main:app --reload --port 8000
```

## Các Endpoint chính
- `GET /health` — Kiểm tra trạng thái server & AI provider đang bật
- `GET /docs` — Swagger UI
- `GET /api/v1/templates` — Danh sách 10 mẫu nhà đẹp từ PostgreSQL
- `GET /api/v1/catalog` — Danh sách 52 đồ vật, cầu thang, tranh tường, vật liệu kèm `thumbnail_url`
- `POST /api/v1/designs/upsert` — Lưu thiết kế & bản nháp tự động (có versioning vào `house_revisions`)
- `GET /api/v1/designs/{design_id}` — Lấy chi tiết căn nhà cho trang tham quan chia sẻ `/design/:id`
- `GET /api/v1/designs/{design_id}/revisions` — Xem lịch sử từng phiên bản đã lưu
- `POST /api/v1/designs/{design_id}/restore/{version}` — Khôi phục lại 1 phiên bản cũ
- `POST /api/v1/ai/analyze` | `/api/v1/ai/chat` | `/api/v1/ai/composite` — Gọi AI bảo mật & tự động ghi `ai_call_logs`
- `GET /api/v1/ai/logs` — Xem lịch sử gọi AI (model, token, thời gian xử lý, lỗi)
- `POST /api/v1/muse/jobs/{job_id}/events` — Callback nhận event Reply-To v2 từ cụm node Muse AI
