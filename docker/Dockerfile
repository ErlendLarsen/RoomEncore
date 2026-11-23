FROM --platform=$BUILDPLATFORM node:22-slim AS web
WORKDIR /src
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/ packages/
COPY web/ web/
RUN npm ci && npm run build -w web

FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:0.5.11 /uv /bin/uv
WORKDIR /app
COPY server/ /app/
# Runs as root: HA Supervisor and compose bind mounts give a root-owned /data.
RUN uv pip install --system --no-cache /app && mkdir -p /data
COPY --from=web /src/web/dist /app/web
ENV ROOMENCORE_DATA_DIR=/data ROOMENCORE_WEB_DIR=/app/web
EXPOSE 8584
VOLUME /data
CMD ["python", "-m", "roomencore"]
