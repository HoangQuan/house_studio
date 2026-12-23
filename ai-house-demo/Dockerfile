# Stage 1: Build React + Vite + Three.js production bundle
# Dùng node:20-alpine ổn định trên Docker cũ của Ubuntu 18.04
FROM node:20-alpine AS build

WORKDIR /app

COPY package*.json ./
RUN if [ -f package-lock.json ]; then \
        npm ci --legacy-peer-deps --no-audit --no-fund; \
    else \
        npm install --legacy-peer-deps --no-audit --no-fund; \
    fi

COPY . .

ENV NODE_OPTIONS="--max-old-space-size=4096"
# Frontend gọi cùng domain (Nginx tự proxy /api/v1 sang ngoinhaso_api:8000)
ENV VITE_API_BASE_URL=""
RUN npm run build

# Stage 2: Serve static files + Reverse proxy API via Nginx
FROM nginx:1.25-alpine

COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
