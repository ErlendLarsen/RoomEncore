"""The public base URL that party join links are built on."""
from __future__ import annotations

from urllib.parse import urlsplit

from roomencore.errors import InvalidRequest


def normalize(url: str) -> str:
    """An http(s) origin without trailing slash, path, query or fragment."""
    url = url.strip()
    try:
        parts = urlsplit(url)
        _ = parts.port
    except ValueError:
        raise InvalidRequest("url is not valid") from None
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise InvalidRequest("url must start with http:// or https:// and name a host")
    if parts.path not in ("", "/") or parts.query or parts.fragment or "#" in url or "?" in url:
        raise InvalidRequest("url must not have a path, query or fragment")
    return f"{parts.scheme}://{parts.netloc}"
