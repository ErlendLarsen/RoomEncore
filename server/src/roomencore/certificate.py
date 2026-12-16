"""The TLS certificate: what is wrong with it, what it says, and reloading a renewed one."""

from __future__ import annotations

import logging
import ssl
import stat
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:  # config imports this module
    from roomencore.config import Settings

log = logging.getLogger("roomencore")

# OpenSSL's reasons for a key of another certificate: the same key type, and another type.
_MISMATCH = ("KEY_VALUES_MISMATCH", "NO_CERTIFICATE_ASSIGNED")


@dataclass(frozen=True)
class CertInfo:
    names: tuple[str, ...]  # DNS names, wildcards included
    expires: float  # epoch seconds


def read_cert(path: Path) -> CertInfo | None:
    """None when the file cannot be read or is not a certificate."""
    try:
        # Private, but the only stdlib way to read a certificate file's names.
        data = ssl._ssl._test_decode_cert(str(path))
        names = tuple(v for kind, v in data.get("subjectAltName", ()) if kind == "DNS")
        return CertInfo(names, ssl.cert_time_to_seconds(data["notAfter"]))
    except Exception:  # whatever is wrong with the file, the server keeps running
        return None


class _Encrypted(Exception):
    pass


def _refuse_password() -> str:
    raise _Encrypted  # without a callback OpenSSL prompts on the terminal


def _load(context: ssl.SSLContext, cert: Path, key: Path) -> None:
    context.load_cert_chain(cert, key, password=_refuse_password)


def _file_problem(path: Path | None, missing: str) -> str | None:
    if path is None:
        return missing
    try:
        if not stat.S_ISREG(path.stat().st_mode):
            return missing
        with path.open("rb"):
            return None
    except (FileNotFoundError, NotADirectoryError):
        return missing
    except OSError:  # not allowed to read it, or its folder
        return "cert_unreadable"


def pair_problem(cert: Path | None, key: Path | None) -> str | None:
    """None when the pair loads, or when neither is set."""
    if cert is None and key is None:
        return None
    problem = _file_problem(cert, "cert_missing") or _file_problem(key, "key_missing")
    if problem:
        return problem
    if read_cert(cert) is None:
        return "cert_unreadable"
    try:
        _load(ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER), cert, key)
    except _Encrypted:
        return "key_encrypted"
    except ssl.SSLError as error:  # a damaged chain, a weak key, not a key at all
        return "key_mismatch" if error.reason in _MISMATCH else "cert_unreadable"
    except OSError:
        return "cert_unreadable"
    return None


class Tls:
    """The configured certificate, as loaded at startup and after each renewal."""

    def __init__(self, settings: Settings) -> None:
        self._cert, self._key = settings.certfile, settings.keyfile
        self._stamp = self._files_stamp()
        self.configured = bool(self._cert or self._key)
        self.problem = pair_problem(self._cert, self._key)
        self.serving = self.configured and self.problem is None
        self.info = read_cert(self._cert) if self._cert else None

    def _files_stamp(self) -> tuple:
        def one(path: Path | None) -> tuple | None:
            try:
                s = path.stat() if path else None  # follows symlinks
            except OSError:
                return None
            return s and (s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns)
        return one(self._cert), one(self._key)

    def reload_if_changed(
            self, build: Callable[[], ssl.SSLContext]) -> ssl.SSLContext | None:
        """A context for renewed files, or None to keep serving the old one.

        A new context each time: loading into the live one keeps a certificate per key type.
        """
        stamp = self._files_stamp()  # taken first, so a write during the load is seen next time
        if stamp == self._stamp:
            if self.serving:  # a failed renewal was undone
                self.problem = None
            return None
        context = None
        problem = pair_problem(self._cert, self._key)  # first, so nothing ever prompts
        if problem is None:
            try:
                context = build()
            except OSError:  # includes SSLError: changed again since the check
                problem = pair_problem(self._cert, self._key) or "cert_unreadable"
        if problem is None:
            self._stamp = stamp  # only on success, so a failure is retried
            self.info = read_cert(self._cert)
            log.info("HTTPS certificate reloaded")
        elif problem != self.problem:
            log.warning("HTTPS certificate not reloaded, keeping the old one: %s", problem)
        self.problem = problem
        return context
