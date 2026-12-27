# Tek servisli yayın (Render): arayüzü derler, arka uçla aynı adresten sunar. Yerel kurulum: docker-compose.yml
FROM node:22-alpine AS arayuz
WORKDIR /app
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ .
RUN npm run build

FROM python:3.13-slim
WORKDIR /app
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/app ./app
RUN python -m compileall -q app
COPY --from=arayuz /app/dist ./web
ENV STATIC_DIR=/app/web PYTHONUNBUFFERED=1
EXPOSE 10000
# PUBLIC_URL verilmezse Render'ın siteye verdiği adres kullanılır
CMD ["sh", "-c", "PUBLIC_URL=\"${PUBLIC_URL:-${RENDER_EXTERNAL_URL:-http://localhost:10000}}\" exec uvicorn app.main:app --host 0.0.0.0 --port \"${PORT:-10000}\""]
