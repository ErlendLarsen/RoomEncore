"""Runs automations: watches state events and a 15 s clock, checks guards, runs actions.

Triggers respect enabled, away mode, cooldown, conditions and the loop guard (one active run per
automation, plus a short settle after it ends). Manual/API runs skip all of those; a test run
also skips the run log and the automation_ran event.
"""
from __future__ import annotations

import asyncio
import contextlib
import logging
import math
import time as _time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime, timedelta

from roomencore.automations.actions import ActionContext
from roomencore.automations.actions.flow import MAX_DEPTH
from roomencore.automations.model import Automation
from roomencore.automations.music_events import music_events
from roomencore.automations.playlist_watch import PlaylistWatch
from roomencore.automations.triggers import playback, playlist
from roomencore.errors import InvalidRequest, NotFound
from roomencore.model import HouseholdState
from roomencore.settings.location import tz
from roomencore.state import Event, SourceStarted, StateChanged

log = logging.getLogger(__name__)

TICK_S = 15
SETTLE_S = 2.0
TEST_WAIT_S = 8


@dataclass(frozen=True)
class RunResult:
    ok: bool
    error: str | None


def _local_now() -> datetime:
    return datetime.now().astimezone()


class Engine:
    def __init__(self, store, backend, scenes, automations, settings,
                 now: Callable[[], datetime] = _local_now,
                 sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
                 clock: Callable[[], float] = _time.monotonic) -> None:
        self.store, self.backend, self.scenes = store, backend, scenes
        self.automations, self.settings = automations, settings
        self._now, self._sleep, self._clock = now, sleep, clock
        self._prev: HouseholdState | None = None
        self._minute: str | None = None
        self._last_fire: dict[str, float] = {}
        self._active: set[str] = set()
        self._ended: dict[str, float] = {}
        self._holds: dict[tuple[str, int], datetime] = {}
        self._watch = PlaylistWatch(backend, clock)
        self._runs: set[asyncio.Task] = set()
        self._loops: list[asyncio.Task] = []
        self.saved_grouping: list[tuple[str, list[str]]] = []

    # lifecycle -----------------------------------------------------------------
    async def start(self) -> None:
        self._prev = self.store.snapshot()
        ready = asyncio.Event()
        self._loops = [asyncio.create_task(self._listen(ready)),
                       asyncio.create_task(self._schedule())]
        await ready.wait()

    async def stop(self) -> None:
        for t in [*self._loops, *self._runs]:
            t.cancel()
        for t in [*self._loops, *self._runs]:
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await t
        self._loops, self._runs = [], set()

    async def drain(self) -> None:
        while self._runs:
            await asyncio.gather(*list(self._runs), return_exceptions=True)

    async def _listen(self, ready: asyncio.Event) -> None:
        async with self.store.subscribe() as sub:
            ready.set()
            async for event in sub:
                try:
                    await self.handle(event)
                except Exception:  # noqa: BLE001 - one bad event must not stop the engine
                    log.exception("automation engine failed on %s", type(event).__name__)

    async def _schedule(self) -> None:
        while True:
            try:
                await self.tick()
            except Exception:  # noqa: BLE001
                log.exception("automation scheduler tick failed")
            await asyncio.sleep(TICK_S)

    # events ----------------------------------------------------------------------
    async def handle(self, event: Event) -> None:
        if isinstance(event, StateChanged):
            await self._on_state(event.state)
        elif isinstance(event, SourceStarted):
            await self._on_source(event)

    async def _on_state(self, cur: HouseholdState) -> None:
        prev, self._prev = self._prev, cur
        if prev is None:
            return
        for payload in music_events(prev, cur):
            self.store.music_event(payload)
        self._watch.release_stopped(cur)
        now = self._now()
        for a in self._enabled():
            for i, cfg in enumerate(a.triggers):
                kind = cfg["type"]
                if kind == "playback" and cfg.get("for_min"):
                    self._track_hold((a.id, i), cfg, prev, cur, now)
                elif kind == "playlist":
                    gid = await self._watch.started((a.id, i), cfg, prev, cur)
                    if gid is not None:
                        self._watch.mark((a.id, i), gid)
                        self._fire(a, kind)
                else:
                    impl = self._trigger_impl(kind)
                    if hasattr(impl, "on_state") and impl.on_state(cfg, prev, cur):
                        self._fire(a, kind)

    async def _on_source(self, event: SourceStarted) -> None:
        cur = self.store.snapshot()
        hits: set[tuple[str, int]] = set()
        fire: dict[str, Automation] = {}
        for a in self._enabled():
            for i, cfg in enumerate(a.triggers):
                if cfg["type"] == "playlist" and playlist.on_event(cfg, event, cur):
                    hits.add((a.id, i))
                    if self._watch.armed((a.id, i)):
                        fire[a.id] = a
        self._watch.release_group(event.group_id, keep=hits)
        for key in hits:
            self._watch.mark(key, event.group_id)
        for a in fire.values():
            self._fire(a, "playlist")

    def _track_hold(self, key, cfg, prev, cur, now) -> None:
        e = playback.edge(cfg, prev, cur)
        if e == playback.wanted(cfg):
            self._holds[key] = now
        elif e is not None:
            self._holds.pop(key, None)

    # clock -----------------------------------------------------------------------
    async def tick(self) -> None:
        now = self._now().astimezone(tz(self.settings))
        key = now.strftime("%Y-%m-%d %H:%M")
        loc = self.settings.location()
        enabled = self._enabled()
        if key != self._minute:
            self._minute = key
            for a in enabled:
                for cfg in a.triggers:
                    impl = self._trigger_impl(cfg["type"])
                    if hasattr(impl, "on_minute") and impl.on_minute(cfg, now, loc):
                        self._fire(a, cfg["type"])
                        break
        by_id = {a.id: a for a in enabled}
        for (aid, i), since in list(self._holds.items()):
            a = by_id.get(aid)
            if a is None or i >= len(a.triggers):
                del self._holds[(aid, i)]
            elif now - since >= timedelta(minutes=a.triggers[i]["for_min"]):
                del self._holds[(aid, i)]
                self._fire(a, "playback")

    # running ---------------------------------------------------------------------
    def _enabled(self) -> list[Automation]:
        return [a for a in self.automations.list() if a.enabled]

    def _trigger_impl(self, kind: str):
        spec = self.automations.registry.triggers.get(kind)
        return spec.impl if spec else None

    def _fire(self, a: Automation, trigger: str) -> bool:
        t = self._clock()
        if a.id in self._active or t - self._ended.get(a.id, -1e9) < SETTLE_S:
            return False
        if self.settings.away_mode():
            return self._skip(a, trigger, "away mode")
        left = a.cooldown_s - (t - self._last_fire.get(a.id, -1e9))
        if left > 0:
            return self._skip(a, trigger, f"cooldown, {math.ceil(left)} s left")
        state, now = self.store.snapshot(), self._now()
        conds = self.automations.registry.conditions
        for c in a.conditions:
            if not conds[c["type"]].impl(c, state, now):
                return self._skip(a, trigger, f"condition not met: {conds[c['type']].label}")
        self._last_fire[a.id] = t
        self._active.add(a.id)  # claim now so a second trigger in the same pass is dropped
        task = asyncio.create_task(self._execute(a, trigger))
        self._runs.add(task)
        task.add_done_callback(self._runs.discard)
        return True

    def _skip(self, a: Automation, trigger: str, reason: str) -> bool:
        try:
            self.automations.get(a.id)
            self.automations.add_skip(a.id, trigger, reason, self._now().timestamp())
        except NotFound:
            pass  # deleted while a trigger was being checked
        return False

    async def run(self, id: str, trigger: str = "manual") -> RunResult:
        """Run now, ignoring enabled, cooldown and conditions (Test now, Shortcuts)."""
        return await self._execute(self.automations.get(id), trigger)

    def launch(self, id: str, trigger: str = "manual") -> None:
        """Start `run` in the background (the API answers 202 straight away)."""
        task = asyncio.create_task(self.run(id, trigger))
        self._runs.add(task)
        task.add_done_callback(self._runs.discard)

    async def test(self, a: Automation, wait: float = TEST_WAIT_S) -> dict:
        """Run the real actions now, unlogged; report the conditions a trigger would see."""
        state, now = self.store.snapshot(), self._now()
        specs = self.automations.registry.conditions
        conds = [{"type": c["type"], "label": specs[c["type"]].label,
                  "met": bool(specs[c["type"]].impl(c, state, now))} for c in a.conditions]
        report = {"conditions": conds, "would_run": all(c["met"] for c in conds)}
        task = asyncio.create_task(self._execute(a, "test", log=False))
        self._runs.add(task)
        task.add_done_callback(self._runs.discard)
        await asyncio.wait({task}, timeout=wait)
        if not task.done() or task.cancelled():
            return {"done": False, "ok": None, "error": None, **report}
        r = task.result()
        return {"done": True, "ok": r.ok, "error": r.error, **report}

    async def run_nested(self, ctx: ActionContext, id: str) -> None:
        if id in ctx.chain:
            raise InvalidRequest(f"automation {id} would run itself")
        if ctx.depth + 1 > MAX_DEPTH:
            raise InvalidRequest(f"automations nest deeper than {MAX_DEPTH}")
        a = self.automations.get(id)
        child = ActionContext(ctx.backend, ctx.store, ctx.scenes, ctx.automations, self,
                              depth=ctx.depth + 1, chain=(*ctx.chain, id),
                              skipped=ctx.skipped, sleep=ctx.sleep)
        await self._actions(child, a.actions)

    async def _actions(self, ctx: ActionContext, actions: list[dict]) -> None:
        specs = self.automations.registry.actions
        for cfg in actions:
            await specs[cfg["type"]].impl(ctx, cfg)

    async def _execute(self, a: Automation, trigger: str, log: bool = True) -> RunResult:
        self._active.add(a.id)
        ctx = ActionContext(self.backend, self.store, self.scenes, self.automations, self,
                            chain=(a.id,), sleep=self._sleep)
        ok, error = True, None
        try:
            await self._actions(ctx, a.actions)
        except asyncio.CancelledError:
            raise
        except Exception as e:  # noqa: BLE001 - any failure is logged on the run
            ok, error = False, str(e) or type(e).__name__
        finally:
            self._active.discard(a.id)
            self._ended[a.id] = self._clock()
        if ok and ctx.skipped:
            error = "skipped unavailable speakers: " + ", ".join(ctx.skipped)
        if not log:
            return RunResult(ok, error)
        try:
            self.automations.get(a.id)
            self.automations.add_run(a.id, trigger, ok, error, self._now().timestamp())
        except NotFound:
            pass  # deleted while running
        self.store.automation_ran(a.id, a.name, ok, error, trigger)
        return RunResult(ok, error)
