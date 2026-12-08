"""Catalogue lookups behind View album, View artist and Start Radio. No sign-in needed."""
from __future__ import annotations

from collections.abc import Awaitable, Callable

from ....errors import NotSupported, ServiceError
from ...model import Item, parse_ref
from .mapping import to_item, to_items

# get(path under the storefront's catalogue, or an Apple `next` path, params)
Get = Callable[..., Awaitable[dict]]
TOP = 10
RELEASES = 100
_VIEWS = (("singles", "Singles"), ("full-albums", "Albums"))


def _catalogue_id(ref: str, kind: str) -> str:
    """The numeric id; library songs (`i.`) and artists (`r.`) have none."""
    _, found, id_ = parse_ref(ref)
    if found != kind or not id_.isdigit():
        raise NotSupported(f"only Apple Music catalogue {kind}s have this")
    return id_


def _first(resource: dict, relation: str) -> Item | None:
    data = ((resource.get("relationships") or {}).get(relation) or {}).get("data")
    return to_item(data[0]) if data else None


async def _resource(get: Get, path: str, params: dict) -> dict:
    return ((await get(path, params)).get("data") or [{}])[0]


async def links(get: Get, ref: str) -> dict[str, Item | None]:
    song = await _resource(get, f"songs/{_catalogue_id(ref, 'track')}",
                           {"include": "albums,artists"})
    return {"album": _first(song, "albums"), "artist": _first(song, "artists")}


async def radio(get: Get, ref: str) -> list[Item]:
    song = await _resource(get, f"songs/{_catalogue_id(ref, 'track')}", {"include": "station"})
    station = _first(song, "station")
    return [station] if station else []


async def _all(get: Get, page: dict) -> list[Item]:
    found = list(page.get("data") or [])
    while page.get("next") and len(found) < RELEASES:
        try:
            page = await get(page["next"])
        except ServiceError:
            break  # a rate limit part way: show what loaded
        if not page.get("data"):
            break
        found += page["data"]
    return to_items(found[:RELEASES])


async def artist_sections(get: Get, ref: str
                          ) -> tuple[Item, list[Item], list[tuple[str, list[Item]]]]:
    """The artist, their top songs, and their singles and albums."""
    id_ = _catalogue_id(ref, "artist")
    artist = await _resource(get, f"artists/{id_}", {"views": "top-songs,singles,full-albums"})
    head = to_item(artist) if artist else None
    if head is None:
        raise NotSupported(f"{ref} is not an Apple Music artist")
    views = artist.get("views") or {}
    top = to_items((views.get("top-songs") or {}).get("data") or [])[:TOP]
    return head, top, [(title, await _all(get, views.get(view) or {})) for view, title in _VIEWS]
