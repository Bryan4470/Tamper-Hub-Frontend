FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
RUN pip install --no-cache-dir "mcp==1.26.0" "fastapi==0.128.0" "uvicorn==0.40.0"
COPY *.py ./
COPY skills ./skills
