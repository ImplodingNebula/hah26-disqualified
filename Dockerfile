# Stage 1: build the React frontend (it imports JSON from ../data, so data/ is copied too)
FROM node:22-alpine AS web
WORKDIR /build
COPY data ./data
COPY web ./web
WORKDIR /build/web
RUN npm ci && npm run build

# Stage 2: the Python API, which also serves the built frontend
FROM python:3.12-slim
WORKDIR /app/api
COPY api/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY api/ .
COPY data /app/data
COPY --from=web /build/web/dist /app/web/dist
ENV DATA_DIR=/app/data WEB_DIST=/app/web/dist
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
