import asyncio
from datetime import timedelta

import pytest

from roomencore.automations.engine import Engine
from roomencore.settings.store import Location
from roomencore.state import AutomationRan, SourceStarted, StateChanged

from .automation_harness import Harness

AT7 = [{"type": "time", "at": "07:00", "weekdays": []}]
OSLO = Location(lat=59.91, lon=10.75, tz="Europe/Oslo", source="manual")


@pytest.fixture
async def h(tmp_path):
    h = await Harness(tmp_path).start()
    h.settings.set_location(OSLO)
    return h


async def changed(h):
    await h.engine.handle(StateChanged(h.store.snapshot()))
    await h.engine.drain()


def runs(h, a):
    return h.automations.runs(a.id)


async def test_time_trigger_fires_once_per_minute(h):
    a = h.add(triggers=AT7)
    await h.engine.tick()
    await h.engine.tick()
    await h.engine.drain()
    assert len(runs(h, a)) == 1
    assert h.store.snapshot().rooms["RINCON_C"].muted is True


async def test_disabled_does_not_trigger_but_runs_manually(h):
    a = h.add(triggers=AT7, enabled=False)
    await h.engine.tick()
    await h.engine.drain()
    assert runs(h, a) == []
    result = await h.engine.run(a.id)
    assert result.ok and runs(h, a)[0]["trigger"] == "manual"


async def test_cooldown_blocks_a_second_trigger(h):
    a = h.add(triggers=AT7, cooldown_s=60)
    assert h.engine._fire(a, "time")
    await h.engine.drain()
    h.clock.t += 30
    assert not h.engine._fire(a, "time")
    h.clock.t += 31
    assert h.engine._fire(a, "time")
    await h.engine.drain()


async def test_false_condition_blocks(h):
    cond = {"type": "room_playing", "room": "RINCON_A", "playing": True}
    a = h.add(triggers=AT7, conditions=[cond])
    assert not h.engine._fire(a, "time")


async def test_cooldown_skip_is_logged_with_reason(h):
    a = h.add(triggers=AT7, cooldown_s=60)
    assert h.engine._fire(a, "time")
    await h.engine.drain()
    h.clock.t += 30
    assert not h.engine._fire(a, "time")
    skip = runs(h, a)[0]
    assert skip["skipped"] == "cooldown, 30 s left" and skip["trigger"] == "time"
    assert skip["at"] == h.clock.now.timestamp()


async def test_condition_skip_names_the_condition(h):
    cond = {"type": "room_playing", "room": "RINCON_A", "playing": True}
    a = h.add(triggers=AT7, conditions=[cond])
    assert not h.engine._fire(a, "time")
    label = h.automations.registry.conditions["room_playing"].label
    assert runs(h, a)[0]["skipped"] == f"condition not met: {label}"


async def test_skip_for_a_deleted_automation_is_not_logged(h):
    cond = {"type": "room_playing", "room": "RINCON_A", "playing": True}
    a = h.add(triggers=AT7, conditions=[cond])
    h.automations.delete(a.id)
    assert not h.engine._fire(a, "time")
    assert runs(h, a) == []


async def test_loop_guard_and_manual_run_log_no_skip(h):
    a = h.add(triggers=AT7, cooldown_s=0, actions=[{"type": "wait", "seconds": 1}])
    assert h.engine._fire(a, "time")
    assert not h.engine._fire(a, "time")  # active: loop guard
    await h.engine.drain()
    assert not h.engine._fire(a, "time")  # settling
    await h.engine.run(a.id)
    assert all(r["skipped"] is None for r in runs(h, a))
    assert len(runs(h, a)) == 2


async def test_loop_guard_and_settle(h, tmp_path):
    gate = asyncio.Event()

    async def held(_s):
        await gate.wait()

    h.engine._sleep = held
    a = h.add(triggers=AT7, cooldown_s=0, actions=[{"type": "wait", "seconds": 1}])
    assert h.engine._fire(a, "time")
    await asyncio.sleep(0)
    assert not h.engine._fire(a, "time")  # still running
    gate.set()
    await h.engine.drain()
    assert not h.engine._fire(a, "time")  # settling
    h.clock.t += 3
    assert h.engine._fire(a, "time")
    await h.engine.drain()


async def test_nesting_depth_and_self_recursion_fail(h):
    leaf = h.add("E")
    d = h.add("D", actions=[{"type": "run_automation", "automation_id": leaf.id}])
    c = h.add("C", actions=[{"type": "run_automation", "automation_id": d.id}])
    b = h.add("B", actions=[{"type": "run_automation", "automation_id": c.id}])
    a = h.add("A", actions=[{"type": "run_automation", "automation_id": b.id}])
    assert (await h.engine.run(b.id)).ok
    deep = await h.engine.run(a.id)
    assert not deep.ok and "deeper" in deep.error
    me = h.add("Me", actions=[{"type": "run_automation", "automation_id": "me"}])
    loop = await h.engine.run(me.id)
    assert not loop.ok and "itself" in loop.error


async def test_run_emits_automation_ran_and_reports_skips(h):
    a = h.add(actions=[{"type": "mute", "rooms": ["RINCON_C", "RINCON_X"], "muted": True}])
    async with h.store.subscribe() as sub:
        result = await h.engine.run(a.id)
        ev = None
        async for e in sub:
            if isinstance(e, AutomationRan):
                ev = e
                break
    assert result.ok and "RINCON_X" in result.error
    assert (ev.id, ev.ok, ev.trigger) == (a.id, True, "manual")


async def test_failed_action_is_logged(h):
    a = h.add(actions=[{"type": "set_volume", "rooms": ["RINCON_C"], "volume": 5}])
    h.fake.fail_next(RuntimeError("speaker said no"))
    result = await h.engine.run(a.id)
    assert (result.ok, result.error) == (False, "speaker said no")
    assert runs(h, a)[0]["ok"] is False


async def test_playback_for_min_fires_after_hold(h):
    a = h.add(triggers=[{"type": "playback", "room": "RINCON_C", "state": "started",
                         "for_min": 2}])
    await h.fake.play("RINCON_C")
    await changed(h)
    await h.engine.tick()
    h.clock.now += timedelta(minutes=1)
    await h.engine.tick()
    await h.engine.drain()
    assert runs(h, a) == []
    h.clock.now += timedelta(minutes=1)
    await h.engine.tick()
    await h.engine.drain()
    assert runs(h, a)[0]["trigger"] == "playback"


async def test_playback_hold_cancelled_by_stop(h):
    a = h.add(triggers=[{"type": "playback", "room": "RINCON_C", "state": "started",
                         "for_min": 2}])
    await h.fake.play("RINCON_C")
    await changed(h)
    await h.fake.pause("RINCON_C")
    await changed(h)
    h.clock.now += timedelta(minutes=3)
    await h.engine.tick()
    await h.engine.drain()
    assert runs(h, a) == []


async def test_deleted_mid_run_does_not_raise(h):
    gate = asyncio.Event()

    async def held(_s):
        await gate.wait()

    h.engine._sleep = held
    a = h.add(actions=[{"type": "wait", "seconds": 1}])
    task = asyncio.create_task(h.engine.run(a.id))
    await asyncio.sleep(0)
    h.automations.delete(a.id)
    gate.set()
    assert (await task).ok


async def test_playlist_source_started_fires_once_per_session(h):
    a = h.add(triggers=[{"type": "playlist", "playlist_id": "pl1"}], cooldown_s=0)
    await h.fake.play("RINCON_C")
    await changed(h)
    await h.engine.handle(SourceStarted("RINCON_C", "pl1", "x"))
    await h.engine.drain()
    h.clock.t += 5
    await h.engine.handle(SourceStarted("RINCON_C", "pl1", "x"))
    await h.engine.drain()
    assert len(runs(h, a)) == 1
    await h.engine.handle(SourceStarted("RINCON_C", "other", "y"))  # re-arms
    h.clock.t += 5
    await h.engine.handle(SourceStarted("RINCON_C", "pl1", "x"))
    await h.engine.drain()
    assert len(runs(h, a)) == 2


async def test_music_events_payloads(h):
    seen = []
    h.store.music_event = seen.append
    await h.fake.enqueue("RINCON_C", "x-sonos-spotify:track1", None, "play_now")
    await changed(h)
    kinds = [p["type"] for p in seen]
    assert "track_changed" in kinds and "source_changed" in kinds


async def test_start_and_stop_listen_for_events(h):
    eng = Engine(h.store, h.fake, h.scenes, h.automations, h.settings,
                 now=lambda: h.clock.now, clock=h.clock.mono)
    a = h.add(triggers=[{"type": "playback", "room": "RINCON_C", "state": "started"}])
    await eng.start()
    await h.fake.play("RINCON_C")
    for _ in range(20):
        await asyncio.sleep(0)
    await eng.drain()
    await eng.stop()
    assert len(runs(h, a)) == 1
