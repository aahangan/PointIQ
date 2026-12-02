# PointIQ Cloud: website + app + model API + accounts/billing in one container.
FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 POINTIQ_DB=/data/pointiq.db
WORKDIR /srv
COPY model/requirements.txt model/requirements.txt
RUN pip install --no-cache-dir -r model/requirements.txt
COPY . .
RUN mkdir -p /data
WORKDIR /srv/model
EXPOSE 8000
CMD gunicorn -w 2 --threads 4 -b 0.0.0.0:${PORT:-8000} --timeout 180 "pointiq_cloud.app:create_app()"
