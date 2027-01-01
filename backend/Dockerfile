FROM node:22-alpine AS frontend-build
WORKDIR /build
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /srv
COPY backend/requirements.txt /srv/requirements.txt
RUN pip install --no-cache-dir -r /srv/requirements.txt
COPY app.py /srv/app.py
COPY examples /srv/examples
COPY backend /srv/backend
COPY --from=frontend-build /build/dist /srv/frontend/dist
RUN useradd --system --uid 10001 reviewer && mkdir -p /data && chown -R reviewer /data
USER reviewer
ENV DATABASE_URL=sqlite:////data/studio.sqlite REVIEW_DB=/data/reviews.db OLLAMA_DOCKER_HOST=1
EXPOSE 8000
CMD ["uvicorn","backend.main:app","--host","0.0.0.0","--port","8000"]
