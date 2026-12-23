FROM python:3.11-slim-bullseye

WORKDIR /app

# Không chạy apt-get để tránh lỗi seccomp dpkg trên Docker cũ của Ubuntu 18.04
# Toàn bộ thư viện trong requirements.txt đều dùng binary wheels.
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

RUN mkdir -p /app/static/uploads /app/static/previews/templates /app/static/previews/catalog

EXPOSE 8000

CMD ["sh", "-c", "alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 2 --no-access-log"]
