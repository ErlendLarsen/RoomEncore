"""Which Sonos service account plays a service's content (spec §6.3).

A favourite or recent from a service carries `sid`/`sn` in its URI and the account token
(`desc`) in its DIDL. Found accounts are cached in a JSON file; misses are not cached, so a
favourite added later is picked up on the next call.
"""
from __future__ import annotations

import html
import json
import re
from dataclasses import asdict, dataclass
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from ..sonos.backend import SonosBackend

_DESC = re.compile(r"<desc\b[^>]*>([^<]+)</desc>")


@dataclass(frozen=True)
class ServiceAccount:
    sid: int
    sn: int
    desc: str


def _account(uri: str, metadata: str | None) -> ServiceAccount | None:
    query = parse_qs(urlsplit(uri).query)
    match = _DESC.search(metadata or "")
    try:
        sid, sn = int(query["sid"][0]), int(query["sn"][0])
    except (KeyError, ValueError):
        return None
    return ServiceAccount(sid, sn, html.unescape(match.group(1))) if match else None


class SonosAccounts:
    def __init__(self, backend: SonosBackend, path: Path) -> None:
        self._backend = backend
        self._path = path

    async def get(self, sid: int) -> ServiceAccount | None:
        cached = self._load()
        if str(sid) in cached:
            return ServiceAccount(**cached[str(sid)])
        for item in await self._items():
            account = _account(item.uri, item.metadata)
            if account is not None and account.sid == sid:
                cached[str(sid)] = asdict(account)
                self._path.write_text(json.dumps(cached))
                return account
        return None

    async def seen_sids(self) -> set[int]:
        """The services that favourites and recently played come from."""
        found = set()
        for item in await self._items():
            try:
                found.add(int(parse_qs(urlsplit(item.uri).query)["sid"][0]))
            except (KeyError, ValueError):
                pass
        return found

    def refresh(self) -> None:
        self._path.unlink(missing_ok=True)

    async def _items(self) -> list:
        return await self._backend.get_favorites() + await self._backend.get_recents()

    def _load(self) -> dict:
        try:
            return json.loads(self._path.read_text())
        except (OSError, ValueError):
            return {}
