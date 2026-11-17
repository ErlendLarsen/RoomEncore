"""Server settings, read from ROOMENCORE_* environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    data_dir: Path = Path("/data")
    host: str = "0.0.0.0"
    port: int = 8584
    token: str | None = None
    poll_interval_s: float = 5.0
    log_level: str = "info"

    @classmethod
    def from_env(cls) -> Settings:
        env = os.environ
        return cls(
            data_dir=Path(env.get("ROOMENCORE_DATA_DIR", "/data")),
            host=env.get("ROOMENCORE_HOST", "0.0.0.0"),
            port=int(env.get("ROOMENCORE_PORT", "8584")),
            token=env.get("ROOMENCORE_TOKEN") or None,
            poll_interval_s=float(env.get("ROOMENCORE_POLL_INTERVAL", "5.0")),
            log_level=env.get("ROOMENCORE_LOG_LEVEL", "info"),
        )
