import asyncio

from roomencore.db import open_db
from roomencore.model import Group, HouseholdState
from roomencore.queue_tidy import QueueTidy
from roomencore.settings.store import SettingsStore
from roomencore.state import StateChanged, StateStore

G = "RINCON_A"


def group(position, playback="playing", shuffle=False, repeat="off"):
    return Group(G, "RINCON_A", ["RINCON_A"], "Kitchen", playback, 10, False, None, None, None,
                 position, 1, shuffle, repeat)


class Backend:
    def __init__(self):
        self.removed = []

    async def queue_remove_range(self, group_id, start, end):
        self.removed.append((group_id, start, end))


def setup(tmp_path):
    settings = SettingsStore(open_db(tmp_path / "t.db"))
    backend = Backend()
    return QueueTidy(StateStore(), backend, settings), backend, settings


def event(g):
    return StateChanged(HouseholdState(1, {}, {G: g}))


async def run(tidy, g):
    await tidy.handle(event(g))
    await tidy.drain()


def test_removes_played_songs_when_the_queue_moves_on(tmp_path):
    tidy, backend, _ = setup(tmp_path)
    asyncio.run(run(tidy, group(3)))
    assert backend.removed == [(G, 0, 3)]


def test_nothing_to_remove_at_the_start_or_outside_the_queue(tmp_path):
    tidy, backend, _ = setup(tmp_path)
    asyncio.run(run(tidy, group(0)))
    asyncio.run(run(tidy, group(None)))
    assert backend.removed == []


def test_keeps_played_songs_when_paused_shuffled_or_repeating(tmp_path):
    tidy, backend, _ = setup(tmp_path)
    for g in (group(3, playback="paused"), group(3, shuffle=True),
              group(3, repeat="all"), group(3, repeat="one")):
        asyncio.run(run(tidy, g))
    assert backend.removed == []


def test_off_switch(tmp_path):
    tidy, backend, settings = setup(tmp_path)
    settings.set_tidy_queue(False)
    asyncio.run(run(tidy, group(3)))
    assert backend.removed == []
    assert settings.tidy_queue() is False


def test_on_by_default(tmp_path):
    assert setup(tmp_path)[2].tidy_queue() is True


def test_one_removal_at_a_time_per_group(tmp_path):
    tidy, backend, _ = setup(tmp_path)

    async def twice():
        await tidy.handle(event(group(3)))
        await tidy.handle(event(group(3)))  # the same state again before the first call ran
        await tidy.drain()
    asyncio.run(twice())
    assert backend.removed == [(G, 0, 3)]


def test_a_failing_speaker_does_not_stop_later_tidying(tmp_path):
    tidy, backend, _ = setup(tmp_path)
    calls = []

    async def boom(group_id, start, end):
        calls.append(end)
        if len(calls) == 1:
            raise RuntimeError("speaker busy")
    backend.queue_remove_range = boom
    asyncio.run(run(tidy, group(3)))
    asyncio.run(run(tidy, group(4)))
    assert calls == [3, 4]
