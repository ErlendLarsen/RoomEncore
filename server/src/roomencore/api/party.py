"""Host party routes: start, change and end a party; moderate guests and requests."""
from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field, StrictBool

from roomencore.api.deps import get_backend, get_party, get_registry, get_store
from roomencore.errors import Conflict, InvalidRequest, NotFound
from roomencore.music.model import Capability
from roomencore.music.ref_registry import Registry
from roomencore.party.model import Party, PartyRequest
from roomencore.party.queueing import queue_at_end, remove_waiting
from roomencore.party.store import PartyStore
from roomencore.settings.public_url import link_base
from roomencore.sonos.backend import SonosBackend
from roomencore.state import StateStore

router = APIRouter(prefix="/party")
Parties = Annotated[PartyStore, Depends(get_party)]
Store = Annotated[StateStore, Depends(get_store)]
Backend = Annotated[SonosBackend, Depends(get_backend)]
Reg = Annotated[Registry, Depends(get_registry)]


class PartyIn(BaseModel):
    group_id: str = Field(min_length=1, max_length=200)
    service: str = Field(min_length=1, max_length=64)
    approval: StrictBool | None = None
    max_waiting: int | None = Field(default=None, ge=1, le=20)
    max_total: int | None = Field(default=None, ge=1, le=200)


class BlockIn(BaseModel):
    blocked: StrictBool


def _party_json(request: Request, parties: PartyStore) -> dict:
    party = parties.get()
    if party is None:
        return {"active": False}
    base = link_base(request.app.state.settings_store.public_url(), str(request.base_url))
    path = f"/party#c={party.code}"
    return {"active": True, **party.to_json(), "join_path": path, "join_url": base + path,
            "guests": [g.to_json() for g in parties.guests()],
            "requests": [r.to_json() for r in parties.requests()]}


def _need_party(parties: PartyStore) -> Party:
    party = parties.get()
    if party is None:
        raise NotFound("no party is running")
    return party


def _request(parties: PartyStore, request_id: int, *, pending: bool = False) -> PartyRequest:
    _need_party(parties)
    found = parties.request(request_id)
    if found is None:
        raise NotFound(f"no request {request_id}")
    if pending and found.status != "pending":
        raise Conflict(f"request {request_id} is {found.status}, not pending")
    return found


@router.get("")
async def get_party_state(request: Request, parties: Parties) -> dict:
    return _party_json(request, parties)


@router.put("")
async def put_party(body: PartyIn, request: Request, parties: Parties, store: Store,
                    registry: Reg) -> dict:
    if body.group_id not in store.snapshot().groups:
        raise NotFound(f"unknown group {body.group_id}")
    provider = registry.peek(body.service)
    if hasattr(provider, "service_id"):  # guests request songs; added services stay out
        raise InvalidRequest(f"{body.service} cannot be used for a party")
    if (provider is None or provider.status() == "not_connected"
            or Capability.SEARCH not in provider.capabilities):
        raise InvalidRequest(f"{body.service} is not a connected service that can search")
    given = {k: getattr(body, k) for k in body.model_fields_set}
    if parties.get() is None:
        parties.start(body.group_id, body.service, given.get("approval") is not False,
                      given.get("max_waiting") or 3, given.get("max_total"))
    else:
        parties.update(**given)
    store.party_changed()
    return _party_json(request, parties)


@router.delete("", status_code=204)
async def end_party(parties: Parties, store: Store) -> Response:
    parties.stop()
    store.party_changed()
    return Response(status_code=204)


@router.post("/code")
async def new_code(request: Request, parties: Parties, store: Store) -> dict:
    _need_party(parties)
    parties.rotate_code()
    store.party_changed()
    return _party_json(request, parties)


@router.post("/requests/{request_id}/approve")
async def approve(request_id: int, parties: Parties, store: Store, backend: Backend,
                  registry: Reg) -> dict:
    party = _need_party(parties)
    found = _request(parties, request_id, pending=True)
    await queue_at_end(backend, store, registry, party.group_id, found.ref)
    updated = parties.set_status(request_id, "queued")
    store.party_changed()
    return updated.to_json()


@router.post("/requests/{request_id}/reject", status_code=204)
async def reject(request_id: int, parties: Parties, store: Store) -> Response:
    _request(parties, request_id, pending=True)
    parties.set_status(request_id, "rejected")
    store.party_changed()
    return Response(status_code=204)


@router.delete("/requests/{request_id}", status_code=204)
async def remove(request_id: int, parties: Parties, store: Store, backend: Backend) -> Response:
    party = _need_party(parties)
    found = _request(parties, request_id)
    if found.status == "queued":
        await remove_waiting(backend, store, party.group_id, found.uri)
    parties.set_status(request_id, "removed")
    store.party_changed()
    return Response(status_code=204)


@router.put("/guests/{guest_id}")
async def block_guest(guest_id: int, body: BlockIn, parties: Parties, store: Store) -> dict:
    _need_party(parties)
    if parties.guest_by_id(guest_id) is None:
        raise NotFound(f"no guest {guest_id}")
    parties.set_blocked(guest_id, body.blocked)
    store.party_changed()
    return parties.guest_by_id(guest_id).to_json()
