FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:0.5.11 /uv /bin/uv
WORKDIR /app
COPY server/ /app/
# Runs as root: HA Supervisor and compose bind mounts give a root-owned /data.
RUN uv pip install --system --no-cache /app && mkdir -p /data
ENV ROOMENCORE_DATA_DIR=/data
EXPOSE 8584
VOLUME /data
CMD ["python", "-m", "roomencore"]
