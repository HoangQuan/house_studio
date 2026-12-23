# Ngôi Nhà Số (`house_studio`)

Nền tảng hỗ trợ lên ý tưởng thiết kế nhà 3D, mặt bằng 2D, phối màu sơn và ghép phối cảnh lên ảnh khu đất thật bằng AI — phát triển bởi **Hoàng Văn Quân** (CEO [Công ty Cổ phần Công nghệ ICI](https://icitech.net/)).

> **Lưu ý:** Ngôi Nhà Số không nhằm mục đích thay thế Kiến trúc sư chuyên nghiệp, mà hỗ trợ Chủ nhà và Kiến trúc sư có cái nhìn trực quan, đồng nhất hơn ngay từ giai đoạn lên ý tưởng. Mọi bóc tách diện tích và dự toán chi phí chỉ mang tính chất tham khảo sơ bộ.

## Cấu trúc dự án

- `ai-house-demo/` — Frontend React 18 + TypeScript + Vite + Tailwind CSS + Three.js + Nginx.
- `ai-house-api/` — Backend FastAPI + SQLAlchemy 2 + Alembic + PostgreSQL + Muse AI / Gemini + Google OAuth + Telegram Alert.
- `docker-compose-ici-server.yaml` — Cấu hình Docker triển khai lên server (`https://ngoinhaso.quanhv.com`).

## Chạy nhanh bằng Docker (Production / Ubuntu 18.04+)

```bash
cp ai-house-api/.env.example ai-house-api/.env
# Điền GOOGLE_API_KEY / MUSE_*, GOOGLE_CLIENT_ID, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID
docker-compose -f docker-compose-ici-server.yaml up -d --build
```

## Chạy phát triển Local

### 1. Backend (`ai-house-api`)
```bash
cd ai-house-api
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python -m alembic upgrade head
python -m uvicorn app.main:app --reload --port 8000
```

### 2. Frontend (`ai-house-demo`)
```bash
cd ai-house-demo
npm install
npm run dev
```
Mở trình duyệt tại `http://localhost:5173`.
