FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /srv
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home planner && mkdir -p /data && chown -R planner:planner /data /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY --chown=planner:planner app app
COPY --chown=planner:planner check_setup.py .
USER planner
EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=5s --retries=5 CMD python -c "import os, urllib.request as r; r.urlopen(f'http://127.0.0.1:{os.getenv(\"BACKEND_PORT\", \"8000\")}/health', timeout=3)"
CMD ["sh", "-c", "python -m uvicorn app.main:app --host 0.0.0.0 --port ${BACKEND_PORT:-8000} --workers 1 --no-access-log"]
