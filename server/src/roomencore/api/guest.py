"""Guest routes: party status, track search and song requests (guest bearer token)."""
from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field

from roomencore.api.deps import get_backend, get_party, get_registry, get_store
from roomencore.errors import InvalidRequest, NotFound
from roomencore.music.model import parse_ref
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


@router.get("/party")
async def party_status(me: Me, parties: Parties, store: Store, backend: Backend) -> dict:
    party = _party(parties)
    group = store.snapshot().groups.get(party.group_id)
    track = group.track if group else None
    mine = parties.guest_requests(me.id)
    uris = await upcoming_uris(backend, store, party.group_id)
    live = [r for r in mine if r.status in ("pending", "queued")]
    return {
        "room": group.name if group else "",
        "service": party.service,
        "approval": party.approval,
        "limits": {"max_waiting": party.max_waiting, "max_total": party.max_total},
        "now_playing": ({"title": track.title, "artist": track.artist, "art": track.art_url}
                        if track else None),
        "mine": [r.to_json() for r in mine],
        "waiting": sum(r.status == "pending" or r.uri in uris for r in live),
        "total": len(live),
    }


@router.get("/search")
async def search(request: Request, parties: Parties, registry: Reg,
                 q: Annotated[str, Query(min_length=1, max_length=200)],
                 limit: Annotated[int, Query(ge=1, le=25)] = 10) -> dict:
    party = _party(parties)
    result = await search_all(registry, q, ["track"], [party.service], limit,
                              cache=request.app.state.search_cache)
    items = [{"ref": i["ref"], "title": i["title"], "artist": i.get("subtitle"),
              "album": None, "art": i.get("art_url")}
             for group in result["groups"] for i in group.get("sections", {}).get("track", [])]
    return {"items": items[:limit]}


@router.post("/requests", status_code=201)
async def add_request(body: RequestIn, me: Me, parties: Parties, store: Store,
                      backend: Backend, registry: Reg) -> dict:
    party = _party(parties)
    provider_id, kind, _ = parse_ref(body.ref)
    if kind != "track" or provider_id != party.service:
        raise InvalidRequest(f"only {party.service} tracks can be requested")
    provider = registry.for_ref(body.ref)
    limits.check(party, parties.guest_requests(me.id),
                 await upcoming_uris(backend, store, party.group_id))
    item = await provider.item(body.ref)
    uri = (await provider.sonos_target(body.ref)).uri
    if party.approval:
        status = "pending"
    else:
        await queue_at_end(backend, store, registry, party.group_id, body.ref)
        status = "queued"
    added = parties.add_request(me.id, body.ref, item.title, item.subtitle, item.art_url,
                                uri, status)
    store.party_changed()
    return added.to_json()
