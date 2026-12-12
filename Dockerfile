# Build on the same Python release used by the primary CI job.
FROM python:3.12-slim AS build
WORKDIR /build
RUN apt-get update && apt-get install -y --no-install-recommends build-essential \
    && rm -rf /var/lib/apt/lists/*
RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH" PIP_CERT=/etc/ssl/certs/ca-certificates.crt

COPY requirements.txt .
# An optional build-only CA bundle supports package mirrors behind TLS proxies.
RUN --mount=type=secret,id=build_ca,target=/etc/ssl/certs/ca-certificates.crt \
    python -m pip install --no-cache-dir -r requirements.txt

# Build the actual package, including prompts, schemas and the shared model list.
COPY pyproject.toml LICENSE NOTICE README.md ./
COPY api/ ./api/
COPY app/ ./app/
COPY cli/ ./cli/
COPY web/app/benchmark/models.json ./web/app/benchmark/models.json
RUN --mount=type=secret,id=build_ca,target=/etc/ssl/certs/ca-certificates.crt \
    python -m pip install --no-cache-dir --no-deps . && python -m pip check

FROM python:3.12-slim
WORKDIR /app
COPY --from=build /opt/venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH" PORT=8000 PYTHONDONTWRITEBYTECODE=1
EXPOSE 8000
CMD ["sh", "-c", "exec python -m uvicorn api.main:app --host 0.0.0.0 --port \"$PORT\""]
