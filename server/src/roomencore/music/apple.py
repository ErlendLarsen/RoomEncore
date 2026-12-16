"""Apple Music catalogue search through the public iTunes Search API (no account needed)."""

from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import aiohttp

from ..errors import NotFound
from ..model import MediaItem, MediaKind
from .provider import ProviderBusy

SEARCH_URL = "https://itunes.apple.com/search"
LOOKUP_URL = "https://itunes.apple.com/lookup"
ENTITY = {"track": "song", "album": "album"}

Fetch = Callable[[str, dict], Awaitable[tuple[int, dict]]]


async def _http_fetch(url: str, params: dict) -> tuple[int, dict]:
    timeout = aiohttp.ClientTimeout(total=3)
    async with aiohttp.ClientSession(timeout=timeout) as session:
        async with session.get(url, params=params) as resp:
            if resp.status != 200:
                return resp.status, {}
            return resp.status, await resp.json(content_type=None)


def _clean_url(url: str) -> str:
    """Keep only the `i` query parameter (the track id); drop tracking params like uo=4."""
    parts = urlsplit(url)
    keep = [(k, v) for k, v in parse_qsl(parts.query) if k == "i"]
    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(keep), ""))


def _art(raw: dict) -> str | None:
    url = raw.get("artworkUrl100")
    return url.replace("100x100", "600x600") if url else None


class AppleCatalog:
    name = "Apple Music"

    def __init__(self, country: str | Callable[[], str], fetch: Fetch | None = None,
                 ttl_s: float = 600, now: Callable[[], float] = time.monotonic) -> None:
        self._country = country if callable(country) else lambda: country
        self._fetch = fetch or _http_fetch
        self._ttl_s = ttl_s
        self._now = now
        self._cache: dict[tuple, tuple[float, list[MediaItem]]] = {}
        self._albums: dict[tuple[str, str], tuple[float, tuple[MediaItem, list[MediaItem]]]] = {}

    async def search(self, query: str, kinds: list[MediaKind], limit: int) -> list[MediaItem]:
        wanted = [k for k in ("track", "album") if k in kinds]
        results = await asyncio.gather(*(self._search_kind(query, k, limit) for k in wanted))
        return [item for r in results for item in r]

    async def _search_kind(self, query: str, kind: MediaKind, limit: int) -> list[MediaItem]:
        country = self._country()  # in the cache key: it can change while we run
        key = (country, query.casefold(), kind, limit)
        cached = self._cache.get(key)
        if cached and self._now() - cached[0] < self._ttl_s:
            return list(cached[1])
        params = {"term": query, "country": country, "limit": limit,
                  "media": "music", "entity": ENTITY[kind]}
        status, body = await self._fetch(SEARCH_URL, params)
        if status != 200:  # 403/429 mean rate-limited; fall back to whatever we last knew
            if cached:
                return list(cached[1])
            raise ProviderBusy(f"iTunes search returned {status}")
        wrapper = "track" if kind == "track" else "collection"
        items = [self._item(r) for r in body.get("results", []) if r.get("wrapperType") == wrapper]
        self._cache[key] = (self._now(), items)
        return list(items)

    async def album(self, album_id: str) -> tuple[MediaItem, list[MediaItem]]:
        country = self._country()
        cached = self._albums.get((country, album_id))
        if cached and self._now() - cached[0] < self._ttl_s:
            return cached[1][0], list(cached[1][1])
        params = {"id": album_id, "entity": "song", "country": country}
        status, body = await self._fetch(LOOKUP_URL, params)
        if status != 200:  # rate-limited: serve the stale album if we have one
            if cached:
                return cached[1][0], list(cached[1][1])
            raise ProviderBusy(f"iTunes lookup returned {status}")
        results = body.get("results", [])
        head = next((r for r in results if r.get("wrapperType") == "collection"), None)
        if head is None:
            raise NotFound(f"unknown album: {album_id}")
        raw_tracks = sorted((r for r in results if r.get("wrapperType") == "track"),
                            key=lambda r: (r.get("discNumber", 1), r.get("trackNumber", 0)))
        out = (self._item(head), [self._item(r) for r in raw_tracks])
        self._albums[country, album_id] = (self._now(), out)
        return out[0], list(out[1])

    def _item(self, r: dict) -> MediaItem:
        if r.get("wrapperType") == "track":
            return MediaItem(
                id=str(r["trackId"]), title=r["trackName"],
                subtitle=f"{r.get('artistName', '')} · {r.get('collectionName', '')}",
                art_url=_art(r), kind="track", service=self.name,
                uri=_clean_url(r["trackViewUrl"]), metadata=None)
        return MediaItem(
            id=str(r["collectionId"]), title=r["collectionName"],
            subtitle=r.get("artistName"), art_url=_art(r), kind="album",
            service=self.name, uri=_clean_url(r["collectionViewUrl"]), metadata=None)
