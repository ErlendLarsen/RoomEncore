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
    assert h.store.snapshot().speakers["RINCON_C"].muted is True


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
    cond = {"type": "speaker_playing", "speaker": "RINCON_A", "playing": True}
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


async def test_away_mode_skips_and_logs_without_consuming_cooldown(h):
    a = h.add(triggers=AT7, cooldown_s=600)
    h.settings.set_away_mode(True)
    assert not h.engine._fire(a, "time")
    await h.engine.drain()
    assert [r["skipped"] for r in runs(h, a)] == ["away mode"]
    assert h.store.snapshot().speakers["RINCON_C"].muted is False
    h.settings.set_away_mode(False)
    assert h.engine._fire(a, "time")  # cooldown untouched, fires at once
    await h.engine.drain()


async def test_manual_run_ignores_away_mode(h):
    a = h.add(triggers=AT7)
    h.settings.set_away_mode(True)
    result = await h.engine.run(a.id)
    assert result.ok and runs(h, a)[0]["trigger"] == "manual"


async def test_condition_skip_names_the_condition(h):
    cond = {"type": "speaker_playing", "speaker": "RINCON_A", "playing": True}
    a = h.add(triggers=AT7, conditions=[cond])
    assert not h.engine._fire(a, "time")
    label = h.automations.registry.conditions["speaker_playing"].label
    assert runs(h, a)[0]["skipped"] == f"condition not met: {label}"


async def test_skip_for_a_deleted_automation_is_not_logged(h):
    cond = {"type": "speaker_playing", "speaker": "RINCON_A", "playing": True}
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
    a = h.add(actions=[{"type": "mute", "speakers": ["RINCON_C", "RINCON_X"], "muted": True}])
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
    a = h.add(actions=[{"type": "set_volume", "speakers": ["RINCON_C"], "volume": 5}])
    h.fake.fail_next(RuntimeError("speaker said no"))
    result = await h.engine.run(a.id)
    assert (result.ok, result.error) == (False, "speaker said no")
    assert runs(h, a)[0]["ok"] is False


async def test_playback_for_min_fires_after_hold(h):
    a = h.add(triggers=[{"type": "playback", "speaker": "RINCON_C", "state": "started",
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
    a = h.add(triggers=[{"type": "playback", "speaker": "RINCON_C", "state": "started",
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
    a = h.add(triggers=[{"type": "playback", "speaker": "RINCON_C", "state": "started"}])
    await eng.start()
    await h.fake.play("RINCON_C")
    for _ in range(20):
        await asyncio.sleep(0)
    await eng.drain()
    await eng.stop()
    assert len(runs(h, a)) == 1


async def test_test_runs_actions_and_reports_conditions(h):
    cond = {"type": "speaker_playing", "speaker": "RINCON_A", "playing": True}
    a = h.add(enabled=False, cooldown_s=600, conditions=[cond])
    h.engine._last_fire[a.id] = h.clock.t
    out = await h.engine.test(a)
    assert h.store.snapshot().speakers["RINCON_C"].muted is True
    assert out["done"] is True and out["ok"] is True and out["error"] is None
    assert out["would_run"] is False
    assert [(c["type"], c["met"]) for c in out["conditions"]] == [("speaker_playing", False)]
    assert out["conditions"][0]["label"]
    assert runs(h, a) == []
    assert a.id not in h.engine._active


async def test_test_would_run_true_without_conditions(h):
    a = h.add()
    out = await h.engine.test(a)
    assert out["would_run"] is True and out["conditions"] == []


async def test_test_emits_no_automation_ran(h):
    a = h.add()
    seen = []

    async def watch():
        async with h.store.subscribe() as sub:
            async for e in sub:
                seen.append(e)

    t = asyncio.create_task(watch())
    await asyncio.sleep(0)
    await h.engine.test(a)
    await asyncio.sleep(0.01)
    t.cancel()
    assert not any(isinstance(e, AutomationRan) for e in seen)


async def test_test_reports_skipped_speakers_and_failures(h):
    a = h.add(actions=[{"type": "mute", "speakers": ["RINCON_C", "RINCON_X"], "muted": True}])
    out = await h.engine.test(a)
    assert out["ok"] is True and "RINCON_X" in out["error"]
    bad = h.add("B", actions=[{"type": "set_volume", "speakers": ["RINCON_C"], "volume": 5}])
    h.fake.fail_next(RuntimeError("speaker said no"))
    out = await h.engine.test(bad)
    assert (out["ok"], out["error"]) == (False, "speaker said no")


async def test_test_self_reference_fails(h):
    me = h.add("Me", actions=[{"type": "run_automation", "automation_id": "me"}])
    out = await h.engine.test(me)
    assert out["ok"] is False and "itself" in out["error"]


async def test_test_slow_action_returns_not_done_and_finishes_unlogged(tmp_path):
    gate = asyncio.Event()

    async def slow(_s: float) -> None:
        await gate.wait()

    h = await Harness(tmp_path, sleep=slow).start()
    a = h.add(actions=[{"type": "wait", "seconds": 5},
                       {"type": "mute", "speakers": ["RINCON_C"], "muted": True}])
    out = await h.engine.test(a, wait=0.01)
    assert out["done"] is False and out["ok"] is None and out["error"] is None
    assert h.store.snapshot().speakers["RINCON_C"].muted is False
    gate.set()
    await h.engine.drain()
    assert h.store.snapshot().speakers["RINCON_C"].muted is True
    assert runs(h, a) == []
    assert a.id not in h.engine._active


async def test_test_cancelled_by_stop_reports_not_done(tmp_path):
    gate = asyncio.Event()

    async def slow(_s: float) -> None:
        await gate.wait()

    h = await Harness(tmp_path, sleep=slow).start()
    a = h.add(actions=[{"type": "wait", "seconds": 5}])
    pending = asyncio.create_task(h.engine.test(a, wait=5))
    await asyncio.sleep(0.01)
    await h.engine.stop()
    out = await pending
    assert out["done"] is False and out["ok"] is None


async def test_matured_playback_hold_while_away_logs_one_skip(h):
    a = h.add(triggers=[{"type": "playback", "speaker": "RINCON_C", "state": "started",
                         "for_min": 2}])
    h.settings.set_away_mode(True)
    await h.fake.play("RINCON_C")
    await changed(h)
    await h.engine.tick()
    h.clock.now += timedelta(minutes=3)
    await h.engine.tick()
    await h.engine.tick()
    await h.engine.drain()
    assert [r["skipped"] for r in runs(h, a)] == ["away mode"]


async def test_disabled_automation_logs_nothing_while_away(h):
    a = h.add(triggers=AT7, enabled=False)
    control = h.add(triggers=AT7)
    h.settings.set_away_mode(True)
    await h.engine.tick()
    await h.engine.drain()
    assert runs(h, a) == []
    assert [r["skipped"] for r in runs(h, control)] == ["away mode"]


async def test_active_run_returns_without_away_skip(h):
    a = h.add(triggers=AT7, cooldown_s=0, actions=[{"type": "wait", "seconds": 1}])
    assert h.engine._fire(a, "time")
    h.settings.set_away_mode(True)
    assert not h.engine._fire(a, "time")  # active: loop guard comes first
    await h.engine.drain()
    assert all(r["skipped"] is None for r in runs(h, a))
