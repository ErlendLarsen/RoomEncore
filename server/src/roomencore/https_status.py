"""What the web app's HTTPS page shows: the certificate, the address and where it points."""

from __future__ import annotations

import socket
import threading
from collections.abc import Callable
from datetime import UTC, datetime
from urllib.parse import urlsplit

from roomencore.certificate import Tls
from roomencore.settings.public_url import lan_ip

LOOKUP_TIMEOUT_S = 3.0


def _resolve(name: str) -> list[str]:
    return sorted({info[4][0] for info in socket.getaddrinfo(name, None, type=socket.SOCK_STREAM)})


def _lookup(resolve: Callable[[str], list[str]], name: str, timeout_s: float) -> list[str]:
    """[] when the lookup fails or takes too long."""
    found: list[str] = []

    def run() -> None:
        try:
            found.extend(resolve(name))
        except Exception:  # the status answers whatever DNS does
            pass

    # getaddrinfo has no timeout; a daemon thread is left behind and never holds up shutdown.
    thread = threading.Thread(target=run, daemon=True)
    thread.start()
    thread.join(timeout_s)
    return [] if thread.is_alive() else found


def _covers(pattern: str, host: str) -> bool:
    pattern = pattern.lower()
    if pattern.startswith("*."):  # exactly one label
        label, _, rest = host.partition(".")
        return bool(label) and rest == pattern[2:]
    return host == pattern


def https_status(tls: Tls, public_url: str | None, port: int | None, server_port: int,
                 resolve: Callable[[str], list[str]] = _resolve,
                 lan: Callable[[], str | None] = lan_ip,
                 timeout_s: float = LOOKUP_TIMEOUT_S) -> dict:
    """Blocks for up to timeout_s on the DNS lookup."""
    public = public_url if public_url and urlsplit(public_url).scheme == "https" else None
    status = {"state": "off", "problem": None, "names": [], "expires": None,
              "address": None, "public_url_covered": None, "port_mismatch": False, "dns": None}
    if not tls.configured:
        if public:  # something else, such as a reverse proxy, handles HTTPS
            status.update(state="external", address=public)
        return status

    status.update(state="on" if tls.serving else "error", problem=tls.problem)
    names = tls.info.names if tls.info else ()
    if tls.info:
        expires = datetime.fromtimestamp(tls.info.expires, UTC)
        status.update(names=list(names), expires=expires.strftime("%Y-%m-%dT%H:%M:%SZ"))
    if public and names:
        host = urlsplit(public).hostname or ""
        status["public_url_covered"] = any(_covers(n, host) for n in names)

    if status["public_url_covered"]:
        status["address"] = public
    elif name := next((n for n in names if "*" not in n), None):
        status["address"] = f"https://{name}" if port is None else f"https://{name}:{port}"

    if status["address"]:
        name = urlsplit(status["address"]).hostname
        addresses = _lookup(resolve, name, timeout_s)
        ip = lan()
        status["dns"] = {"name": name, "addresses": addresses,
                         "points_here": None if ip is None else ip in addresses}
        # Phones open the saved address as written (443 without a port).
        status["port_mismatch"] = bool(
            status["state"] == "on" and status["address"] == public
            and status["dns"]["points_here"] and (urlsplit(public).port or 443) != server_port)
    return status
