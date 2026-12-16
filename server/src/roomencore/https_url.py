"""Which HTTPS address a certificate gives: for the web app's link and the HTTPS page."""

from __future__ import annotations

from urllib.parse import urlsplit


def _covers(pattern: str, host: str) -> bool:
    pattern = pattern.lower()
    if pattern.startswith("*."):  # exactly one label
        label, _, rest = host.partition(".")
        return bool(label) and rest == pattern[2:]
    return host == pattern


def covered(public_url: str, names: tuple[str, ...]) -> bool:
    """Whether the certificate's names cover the address's host; the port does not count."""
    host = urlsplit(public_url).hostname or ""
    return any(_covers(n, host) for n in names)


def https_address(public_url: str | None, names: tuple[str, ...], port: int | None) -> str | None:
    """The https public address if the certificate covers it, else its first non-wildcard name."""
    if public_url and urlsplit(public_url).scheme == "https" and covered(public_url, names):
        return public_url
    name = next((n for n in names if "*" not in n), None)
    if name is None:
        return None
    return f"https://{name}" if port is None else f"https://{name}:{port}"
