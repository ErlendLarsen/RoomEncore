"""StateStore: the live household model, with change events for subscribers."""

from __future__ import annotations

import asyncio
from collections import deque
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, replace

from roomencore.model import Group, HouseholdState, Speaker


@dataclass(frozen=True)
class StateChanged:
    state: HouseholdState


@dataclass(frozen=True)
class QueueChanged:
    group_id: str
    queue_version: int


@dataclass(frozen=True)
class EnqueueFailed:
    group_id: str
    error: str
    detail: str


@dataclass(frozen=True)
class ScenesChanged:
    pass


@dataclass(frozen=True)
class SettingsChanged:
    pass


@dataclass(frozen=True)
class SourceStarted:
    """RoomEncore itself started something (a playlist, album, station) in a group."""
    group_id: str
    item_id: str | None
    uri: str
    title: str | None = None
    art_url: str | None = None


@dataclass(frozen=True)
class MusicEvent:
    """A music push (playlist_changed, music_accounts_changed), sent to clients as-is."""
    payload: dict


@dataclass(frozen=True)
class AutomationRan:
    id: str
    name: str
    ok: bool
    error: str | None
    trigger: str


@dataclass(frozen=True)
class AutomationsChanged:
    pass


@dataclass(frozen=True)
class PartyChanged:
    pass


Event = (StateChanged | QueueChanged | EnqueueFailed | ScenesChanged | SettingsChanged
         | SourceStarted | MusicEvent | AutomationRan | AutomationsChanged | PartyChanged)


class Subscription:
    """Per-subscriber event buffer. Only the latest StateChanged is kept; others never drop."""

    def __init__(self) -> None:
        self._events: deque[Event] = deque()
        self._wake = asyncio.Event()

    def push(self, event: Event) -> None:
        if isinstance(event, StateChanged):
            for old in [e for e in self._events if isinstance(e, StateChanged)]:
                self._events.remove(old)
        self._events.append(event)
        self._wake.set()

    def pending_state_changes(self) -> int:
        return sum(isinstance(e, StateChanged) for e in self._events)

    def __aiter__(self) -> Subscription:
        return self

    async def __anext__(self) -> Event:
        while not self._events:
            self._wake.clear()
            await self._wake.wait()
        return self._events.popleft()


class StateStore:
    def __init__(self) -> None:
        self._state = HouseholdState(version=0, speakers={}, groups={})
        self._subs: set[Subscription] = set()

    def snapshot(self) -> HouseholdState:
        return self._state

    def replace(self, speakers: dict[str, Speaker], groups: dict[str, Group]) -> None:
        self._set(dict(speakers), dict(groups))

    def update_speaker(self, speaker: Speaker) -> None:
        self._set({**self._state.speakers, speaker.id: speaker}, self._state.groups)

    def update_group(self, group: Group) -> None:
        self._set(self._state.speakers, {**self._state.groups, group.id: group})

    def queue_changed(self, group_id: str) -> None:
        group = self._state.groups.get(group_id)
        if group is None:
            return
        version = group.queue_version + 1
        self.update_group(replace(group, queue_version=version))
        self._emit(QueueChanged(group_id, version))

    def enqueue_failed(self, group_id: str, error: str, detail: str) -> None:
        self._emit(EnqueueFailed(group_id, error, detail))

    def music_event(self, payload: dict) -> None:
        self._emit(MusicEvent(payload))

    def scenes_changed(self) -> None:
        self._emit(ScenesChanged())

    def settings_changed(self) -> None:
        self._emit(SettingsChanged())

    def party_changed(self) -> None:
        self._emit(PartyChanged())

    def source_started(self, group_id: str, item_id: str | None, uri: str,
                       title: str | None = None, art_url: str | None = None) -> None:
        self._emit(SourceStarted(group_id, item_id, uri, title, art_url))

    def automation_ran(self, id: str, name: str, ok: bool, error: str | None,
                       trigger: str) -> None:
        self._emit(AutomationRan(id, name, ok, error, trigger))

    def automations_changed(self) -> None:
        self._emit(AutomationsChanged())

    @asynccontextmanager
    async def subscribe(self) -> AsyncIterator[Subscription]:
        sub = Subscription()
        self._subs.add(sub)
        try:
            yield sub
        finally:
            self._subs.discard(sub)

    def _set(self, speakers: dict[str, Speaker], groups: dict[str, Group]) -> None:
        if speakers == self._state.speakers and groups == self._state.groups:
            return
        self._state = HouseholdState(self._state.version + 1, speakers, groups)
        self._emit(StateChanged(self._state))

    def _emit(self, event: Event) -> None:
        for sub in self._subs:
            sub.push(event)
