"""Shared setup for automation action/engine tests (FakeBackend, real stores)."""
from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo

from roomencore.automations.build import build_registry
from roomencore.automations.engine import Engine
from roomencore.automations.store import AutomationStore
from roomencore.db import open_db
from roomencore.scenes.store import SceneStore
from roomencore.settings.store import SettingsStore
from roomencore.sonos.fake import FakeBackend
from roomencore.state import StateStore

TZ = ZoneInfo("Europe/Oslo")


class Clock:
    def __init__(self) -> None:
        self.t = 1000.0
        self.now = datetime(2026, 11, 23, 7, 0, 5, tzinfo=TZ)

    def mono(self) -> float:
        return self.t


class Harness:
    def __init__(self, tmp_path, sleep=None) -> None:
        self.fake = FakeBackend([("RINCON_A", "Living Room"), ("RINCON_B", "Kitchen"),
                                 ("RINCON_C", "Bathroom")])
        self.store = StateStore()
        self.db = open_db(tmp_path / "roomencore.db")
        self.automations = AutomationStore(self.db, build_registry())
        self.scenes = SceneStore(self.db)
        self.settings = SettingsStore(self.db)
        self.clock = Clock()
        self.sleeps: list[float] = []

        async def fake_sleep(s: float) -> None:
            self.sleeps.append(s)

        self.engine = Engine(self.store, self.fake, self.scenes, self.automations, self.settings,
                             now=lambda: self.clock.now, sleep=sleep or fake_sleep,
                             clock=self.clock.mono)

    async def start(self) -> Harness:
        await self.fake.start(self.store)
        self.engine._prev = self.store.snapshot()
        return self

    def add(self, name="A", actions=None, **kw):
        return self.automations.create({
            "name": name, "triggers": kw.pop("triggers", []),
            "actions": actions or [{"type": "mute", "speakers": ["RINCON_C"], "muted": True}],
            **kw})

    def volume(self, rid: str) -> int:
        return self.store.snapshot().speakers[rid].volume
