"""Guest routes: party status, track search and song requests (guest bearer token)."""
from __future__ import annotations

import asyncio
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field

from roomencore.api.deps import get_backend, get_party, get_registry, get_store
from roomencore.auth import Unauthorized
from roomencore.errors import Blocked, InvalidRequest, NotFound, ProviderNotConnected
from roomencore.model import Track
from roomencore.music.model import Capability, parse_ref
from roomencore.music.ref_registry import Registry
from roomencore.music.search import search_all
from roomencore.party import limits
from roomencore.party.guest_auth import require_guest
from roomencore.party.model import Guest, Party
from roomencore.party.queueing import queue_at_end, upcoming_uris
from roomencore.party.store import PartyStore
from roomencore.sonos.backend import SonosBackend
from roomencore.state import StateStore

router = APIRouter(prefix="/guest", dependencies=[Depends(require_guest)])
Me = Annotated[Guest, Depends(require_guest)]
Parties = Annotated[PartyStore, Depends(get_party)]
Store = Annotated[StateStore, Depends(get_store)]
Backend = Annotated[SonosBackend, Depends(get_backend)]
Reg = Annotated[Registry, Depends(get_registry)]


class RequestIn(BaseModel):
    ref: str = Field(min_length=1, max_length=500)


def _party(parties: PartyStore) -> Party:
    party = parties.get()
    if party is None:
        raise NotFound("no party is running")
    return party


def _lock_for(request: Request, guest_id: int) -> asyncio.Lock:
    locks: dict[int, asyncio.Lock] = request.app.state.guest_locks
    return locks.setdefault(guest_id, asyncio.Lock())


def _still_welcome(parties: PartyStore, me: Guest) -> Party:
    now = parties.guest_by_id(me.id)
    if now is None or parties.get() is None:
        raise Unauthorized()
    if now.blocked:
        raise Blocked("You have been blocked from this party")
    return _party(parties)


def _now_playing(track: Track) -> dict:
    """A station or show is named, with the stream's song beside a station."""
    title, artist = track.title, track.artist
    if track.kind == "radio" and track.source:
        title, artist = track.source, " – ".join(p for p in (artist, title) if p) or None
    elif track.kind == "podcast":
        artist = track.source or artist
    return {"title": title, "artist": artist, "art": track.art_url}


@router.get("/party")
async def party_status(me: Me, parties: Parties, store: Store, backend: Backend) -> dict:
    party = _party(parties)
    group = store.snapshot().groups.get(party.group_id)
    track = group.track if group else None
    mine = parties.guest_requests(me.id)
    uris = await upcoming_uris(backend, store, party.group_id)
    return {
        "speaker": group.name if group else "",
        "service": party.service,
        "approval": party.approval,
        "limits": {"max_waiting": party.max_waiting, "max_total": party.max_total},
        "now_playing": _now_playing(track) if track else None,
        "mine": [r.to_json() for r in mine],
        "waiting": limits.waiting(mine, uris),
        "total": sum(r.status in ("pending", "queued") for r in mine),
    }


@router.get("/search")
async def search(request: Request, parties: Parties, registry: Reg,
                 q: Annotated[str, Query(min_length=1, max_length=200)],
                 limit: Annotated[int, Query(ge=1, le=25)] = 10,
                 cursor: str | None = None) -> dict:
    party = _party(parties)
    if cursor is None:
        result = await search_all(registry, q, ["track"], [party.service], limit,
                                  cache=request.app.state.search_cache)
        groups = result["groups"]
        found = [i for g in groups for i in g.get("sections", {}).get("track", [])]
        more = next((g["next"]["track"] for g in groups if g["next"].get("track")), None)
    else:  # the next page of the same search, straight from the party's service
        page = (await registry.require(party.service, Capability.SEARCH)
                .search(q, ["track"], limit, cursor)).get("track")
        found = [i.to_json() for i in page.items] if page else []
        more = page.next if page else None
    items = [{"ref": i["ref"], "title": i["title"], "artist": i.get("subtitle"),
              "album": None, "art": i.get("art_url")} for i in found]
    return {"items": items[:limit], "next": more}


@router.post("/requests", status_code=201)
async def add_request(body: RequestIn, request: Request, me: Me, parties: Parties, store: Store,
                      backend: Backend, registry: Reg) -> dict:
    party = _party(parties)
    provider_id, kind, _ = parse_ref(body.ref)
    if kind != "track" or provider_id != party.service:
        raise InvalidRequest(f"only {party.service} tracks can be requested")
    provider = registry.for_ref(body.ref)
    if provider.status() == "not_connected":  # some answer lookups signed out; a party needs more
        raise ProviderNotConnected(f"{provider.name} is not connected")
    async with _lock_for(request, me.id):  # check and add as one step, or a burst skips limits
        limits.check(party, parties.guest_requests(me.id),
                     await upcoming_uris(backend, store, party.group_id))
        item = await provider.item(body.ref)
        uri = (await provider.sonos_target(body.ref)).uri
        party = _still_welcome(parties, me)  # blocked, ended or replaced while we waited
        if party.approval:
            status = "pending"
        else:
            await queue_at_end(backend, store, registry, party.group_id, body.ref)
            status = "queued"
        added = parties.add_request(me.id, body.ref, item.title, item.subtitle, item.art_url,
                                    uri, status)
    store.party_changed()
    return added.to_json()
