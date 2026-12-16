"""Pinned lists: `radio` and one per service, stored as item snapshots so Home asks no service."""
from __future__ import annotations

from ..errors import InvalidRequest, NotFound
from .model import Item, parse_ref
from .ref_registry import Registry

RADIO = "radio"
MAX_PINS = 50
NO_LIST = {"sonos"}  # has favourites of its own
FIELDS = ("ref", "kind", "title", "subtitle", "art_url", "playable", "browsable", "provider")


def has_list(provider_id: str) -> bool:
    return provider_id not in NO_LIST


def snapshot(item: dict) -> dict:
    return {k: item.get(k) for k in FIELDS}


def present(items: list[dict], registry: Registry) -> list[Item]:
    """The pins whose service is still there; a signed-out one counts.
    A provider that forgets items over a restart gets these copies back."""
    out = []
    for d in items:
        if (provider := registry.peek(parse_ref(d["ref"])[0])) is None:
            continue
        out.append(item := Item(**d))
        if seed := getattr(provider, "seed", None):
            seed(item)
    return out


def check(list_id: str, items: list[dict], registry: Registry) -> None:
    if list_id != RADIO and not (has_list(list_id) and registry.peek(list_id) is not None):
        raise NotFound(f"no pinned list: {list_id}")
    seen: set[str] = set()
    for item in items:
        provider = parse_ref(item["ref"])[0]
        if item["ref"] in seen:
            raise InvalidRequest(f"{item['ref']} is listed twice")
        seen.add(item["ref"])
        if item["provider"] != provider:
            raise InvalidRequest(f"{item['ref']} is not from {item['provider']}")
        if list_id == RADIO and item["kind"] != "station":
            raise InvalidRequest("the radio list takes only stations")
        if list_id not in (RADIO, provider):
            raise InvalidRequest(f"{item['ref']} does not belong in the {list_id} list")
