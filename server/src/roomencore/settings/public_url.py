"""The base URL that party join links and pairing links are built on."""
from __future__ import annotations

import socket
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


def lan_ip() -> str | None:
    """This machine's address on the local network, or None. Sends no packets."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(("10.255.255.255", 1))
        except OSError:
            return None
        ip = s.getsockname()[0]
    return None if ip.startswith(("127.", "0.")) else ip


def link_base(public_url: str | None, request_url: str) -> str:
    """The public URL if set, else the request's own, with a loopback host (Home Assistant
    calls the add-on on 127.0.0.1) swapped for the LAN address a phone can open."""
    if public_url:
        return public_url
    parts = urlsplit(request_url)
    if parts.hostname in ("localhost", "127.0.0.1", "::1") and (ip := lan_ip()):
        parts = parts._replace(netloc=f"{ip}:{parts.port}" if parts.port else ip)
    return parts.geturl().rstrip("/")
