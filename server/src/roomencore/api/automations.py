"""Automation endpoints: CRUD, run now, enable, run log and the type catalog.

Handlers are async so every AutomationStore call runs on the event loop.
"""
from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Body, Depends, Request, Response
from pydantic import BaseModel

from roomencore.api.deps import get_store
from roomencore.automations.catalog import catalog
from roomencore.automations.engine import Engine
from roomencore.automations.model import Automation
from roomencore.automations.store import AutomationStore
from roomencore.errors import Unavailable
from roomencore.state import StateStore

router = APIRouter(prefix="/automations")
Store = Annotated[StateStore, Depends(get_store)]
Draft = Annotated[dict[str, Any], Body()]


def get_automations(request: Request) -> AutomationStore:
    return request.app.state.automations


def get_engine(request: Request) -> Engine:
    engine = request.app.state.engine
    if engine is None:
        raise Unavailable("automations need a speaker backend")
    return engine


Automations = Annotated[AutomationStore, Depends(get_automations)]
Runner = Annotated[Engine, Depends(get_engine)]


class EnabledIn(BaseModel):
    enabled: bool


def _out(a: Automation, autos: AutomationStore) -> dict[str, Any]:
    return {**a.to_dict(), "last_run": autos.last_run(a.id)}


@router.get("/catalog")
async def get_catalog(autos: Automations) -> dict:
    return catalog(autos.registry)


@router.get("")
async def list_automations(autos: Automations) -> list[dict]:
    return [_out(a, autos) for a in autos.list()]


@router.post("", status_code=201)
async def create_automation(draft: Draft, autos: Automations, store: Store) -> dict:
    a = autos.create(draft)
    store.automations_changed()
    return _out(a, autos)


@router.post("/test")
async def test_draft(draft: Draft, autos: Automations, engine: Runner) -> dict:
    body = autos.validate(draft)
    aid = draft.get("id")
    if not isinstance(aid, str) or not any(a.id == aid for a in autos.list()):
        aid = ":draft"  # slugify never makes this, so it cannot match a saved automation
    a = Automation.from_dict({**body, "id": aid, "name": draft["name"].strip()})
    return await engine.test(a)


@router.get("/{aid}")
async def get_automation(aid: str, autos: Automations) -> dict:
    return _out(autos.get(aid), autos)


@router.put("/{aid}")
async def update_automation(aid: str, draft: Draft, autos: Automations, store: Store) -> dict:
    a = autos.update(aid, draft)
    store.automations_changed()
    return _out(a, autos)


@router.post("/{aid}/duplicate", status_code=201)
async def duplicate_automation(aid: str, autos: Automations, store: Store) -> dict:
    a = autos.duplicate(aid)
    store.automations_changed()
    return _out(a, autos)


@router.put("/{aid}/enabled")
async def set_enabled(aid: str, body: EnabledIn, autos: Automations, store: Store) -> dict:
    a = autos.set_enabled(aid, body.enabled)
    store.automations_changed()
    return _out(a, autos)


@router.delete("/{aid}", status_code=204)
async def delete_automation(aid: str, autos: Automations, store: Store) -> Response:
    autos.delete(aid)
    store.automations_changed()
    return Response(status_code=204)


@router.post("/{aid}/run", status_code=202)
async def run_automation(aid: str, autos: Automations, engine: Runner) -> dict:
    autos.get(aid)
    engine.launch(aid)
    return {"accepted": True}


@router.get("/{aid}/runs")
async def list_runs(aid: str, autos: Automations) -> list[dict]:
    autos.get(aid)
    return autos.runs(aid)


@router.post("/{aid}/test")
async def test_saved(aid: str, autos: Automations, engine: Runner) -> dict:
    return await engine.test(autos.get(aid))
