"""Server settings, read from ROOMENCORE_* environment variables."""

from __future__ import annotations

import json
import os
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

from roomencore.certificate import pair_problem

ADDON_OPTIONS = Path("/data/options.json")  # written by the HA Supervisor
ADDON_SSL = Path("/ssl")


@dataclass(frozen=True)
class Settings:
    data_dir: Path = Path("/data")
    host: str = "0.0.0.0"
    port: int = 8584
    token: str | None = None
    poll_interval_s: float = 5.0
    log_level: str = "info"
    web_dir: Path | None = None
    certfile: Path | None = None
    keyfile: Path | None = None
    country: str | None = None  # None: ask Home Assistant, then fall back to "us"
    smapi_services: tuple[str, ...] = ("Spotify",)
    supervisor_token: str | None = None
    advertise_host: str | None = None

    @classmethod
    def from_env(cls, env: Mapping[str, str] = os.environ,
                 options_path: Path = ADDON_OPTIONS, ssl_dir: Path = ADDON_SSL) -> Settings:
        options = json.loads(options_path.read_text()) if options_path.is_file() else {}
        cert = env.get("ROOMENCORE_CERTFILE") or (
            str(ssl_dir / options["certfile"]) if options.get("certfile") else None)
        key = env.get("ROOMENCORE_KEYFILE") or (
            str(ssl_dir / options["keyfile"]) if options.get("keyfile") else None)
        web = env.get("ROOMENCORE_WEB_DIR")
        return cls(
            data_dir=Path(env.get("ROOMENCORE_DATA_DIR", "/data")),
            host=env.get("ROOMENCORE_HOST", "0.0.0.0"),
            port=int(env.get("ROOMENCORE_PORT", "8584")),
            token=env.get("ROOMENCORE_TOKEN") or None,
            poll_interval_s=float(env.get("ROOMENCORE_POLL_INTERVAL", "5.0")),
            log_level=env.get("ROOMENCORE_LOG_LEVEL", "info"),
            web_dir=Path(web) if web else None,
            certfile=Path(cert) if cert else None,
            keyfile=Path(key) if key else None,
            supervisor_token=env.get("SUPERVISOR_TOKEN") or None,
            advertise_host=env.get("ROOMENCORE_ADVERTISE_HOST") or None,
            smapi_services=_services(env.get("ROOMENCORE_SMAPI_SERVICES")),
            country=(env.get("ROOMENCORE_COUNTRY") or options.get("country") or "").lower() or None,
        )


def _services(raw: str | None) -> tuple[str, ...]:
    if raw is None:
        return ("Spotify",)
    names = (n.strip() for n in raw.split(","))
    return tuple(n for n in names if n and n != "Apple Music")  # its SMAPI fails (M0)


def tls_files(settings: Settings) -> tuple[Path, Path] | None:
    """Cert and key when both load; None means serve plain HTTP."""
    c, k = settings.certfile, settings.keyfile
    return (c, k) if c and k and pair_problem(c, k) is None else None
