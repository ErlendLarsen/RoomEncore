"""The HTTPS address the web app links to when it is opened over plain HTTP."""

from __future__ import annotations

import ssl
from pathlib import Path
from urllib.parse import urlsplit


def cert_name(certfile: Path) -> str | None:
    """First DNS name in the certificate that is not a wildcard."""
    try:
        # Private, but the only stdlib way to read a certificate file's names.
        names = ssl._ssl._test_decode_cert(str(certfile)).get("subjectAltName", ())
        return next((v for kind, v in names if kind == "DNS" and "*" not in v), None)
    except Exception:  # /health must answer whatever is wrong with the file
        return None


def https_url(public_url: str | None, certfile: Path | None, port: int | None) -> str | None:
    """None without a certificate, or when there is no address to give."""
    if certfile is None:
        return None
    if public_url and urlsplit(public_url).scheme == "https":
        return public_url
    name = cert_name(certfile)
    if name is None:
        return None
    return f"https://{name}" if port is None else f"https://{name}:{port}"
