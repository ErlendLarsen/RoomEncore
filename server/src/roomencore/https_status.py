"""What the web app's HTTPS page shows: the certificate, the address and where it points."""

from __future__ import annotations

import socket
import threading
from collections.abc import Callable
from datetime import UTC, datetime
from urllib.parse import urlsplit

from roomencore.certificate import Tls
from roomencore.https_url import covered, https_address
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
    info = tls.info  # once: a renewal can replace it while this thread runs
    names = info.names if info else ()
    if info:
        expires = datetime.fromtimestamp(info.expires, UTC)
        status.update(names=list(names), expires=expires.strftime("%Y-%m-%dT%H:%M:%SZ"))
    if public and names:
        status["public_url_covered"] = covered(public, names)
    status["address"] = https_address(public, names, port)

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
