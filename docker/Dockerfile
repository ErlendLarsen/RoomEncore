FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:0.5.11 /uv /bin/uv
WORKDIR /app
COPY server/ /app/
RUN uv pip install --system --no-cache /app \
 && useradd --system --uid 1000 roomencore \
 && mkdir -p /data && chown roomencore /data
USER roomencore
ENV ROOMENCORE_DATA_DIR=/data
EXPOSE 8584
VOLUME /data
CMD ["python", "-m", "roomencore"]
