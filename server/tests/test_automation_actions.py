import pytest

from roomencore.automations.actions import ActionContext
from roomencore.errors import InvalidRequest

from .automation_harness import Harness


@pytest.fixture
async def h(tmp_path):
    return await Harness(tmp_path).start()


def ctx(h):
    async def sleep(s):
        h.sleeps.append(s)
    return ActionContext(h.fake, h.store, h.scenes, h.automations, h.engine, sleep=sleep)


async def act(h, cfg, c=None):
    c = c or ctx(h)
    await h.automations.registry.actions[cfg["type"]].impl(c, cfg)
    return c


async def test_set_volume_absolute_and_delta_are_clamped(h):
    await act(h, {"type": "set_volume", "speakers": ["RINCON_A"], "volume": 150})
    assert h.volume("RINCON_A") == 100
    await act(h, {"type": "set_volume", "speakers": ["RINCON_A", "RINCON_B"], "delta": -30})
    assert (h.volume("RINCON_A"), h.volume("RINCON_B")) == (70, 0)


async def test_set_volume_fade_steps_once_per_second(h):
    await act(h, {"type": "set_volume", "speakers": ["RINCON_C"], "volume": 60, "fade_s": 4})
    assert h.sleeps == [1, 1, 1]
    assert h.volume("RINCON_C") == 60


async def test_mute_and_unknown_speaker_is_skipped(h):
    c = await act(h, {"type": "mute", "speakers": ["RINCON_C", "RINCON_X"], "muted": True})
    assert h.store.snapshot().speakers["RINCON_C"].muted is True
    assert c.skipped == ["RINCON_X"]


async def test_pause_all_pauses_only_playing_groups(h):
    await h.fake.play("RINCON_A")
    await act(h, {"type": "pause"})
    groups = h.store.snapshot().groups
    assert groups["RINCON_A"].playback == "paused"
    assert groups["RINCON_B"].playback == "stopped"


async def test_group_then_ungroup(h):
    await act(h, {"type": "group", "coordinator": "RINCON_A", "members": ["RINCON_B"]})
    assert h.store.snapshot().speakers["RINCON_B"].group_id == "RINCON_A"
    await act(h, {"type": "ungroup", "speakers": ["RINCON_B"]})
    assert h.store.snapshot().speakers["RINCON_B"].group_id == "RINCON_B"


async def test_group_without_coordinator_fails(h):
    h.fake.set_unavailable("RINCON_A")
    with pytest.raises(InvalidRequest):
        await act(h, {"type": "group", "coordinator": "RINCON_A", "members": ["RINCON_B"]})


async def test_play_source_enqueues_and_announces(h):
    seen = []
    h.store.source_started = lambda *a: seen.append(a)
    await act(h, {"type": "play_source", "speakers": ["RINCON_C"],
                  "source": {"id": "pl1", "uri": "x-file:song", "title": "Song"}})
    g = h.store.snapshot().groups["RINCON_C"]
    assert g.playback == "playing"
    assert g.track.uri == "x-file:song"
    assert seen == [("RINCON_C", "pl1", "x-file:song", "Song", None)]


async def test_play_source_with_no_speakers_fails(h):
    with pytest.raises(InvalidRequest):
        await act(h, {"type": "play_source", "speakers": ["RINCON_X"], "source": {"uri": "x"}})


async def test_wait_uses_context_sleep(h):
    await act(h, {"type": "wait", "seconds": 5})
    assert h.sleeps == [5]


async def test_sleep_timer_sets_once_per_group(h):
    await act(h, {"type": "group", "coordinator": "RINCON_A", "members": ["RINCON_B"]})
    calls = []
    real = h.fake.set_sleep_timer

    async def spy(group_id, seconds):
        calls.append((group_id, seconds))
        await real(group_id, seconds)

    h.fake.set_sleep_timer = spy
    await act(h, {"type": "sleep_timer", "speakers": ["RINCON_A", "RINCON_B", "RINCON_C"],
                  "minutes": 30})
    assert calls == [("RINCON_A", 1800), ("RINCON_C", 1800)]
    assert h.store.snapshot().groups["RINCON_A"].sleep_timer_s == 1800


async def test_sleep_timer_zero_or_missing_minutes_clears(h):
    calls = []

    async def spy(group_id, seconds):
        calls.append((group_id, seconds))

    h.fake.set_sleep_timer = spy
    await act(h, {"type": "sleep_timer", "speakers": ["RINCON_A"], "minutes": 0})
    await act(h, {"type": "sleep_timer", "speakers": ["RINCON_B"], "minutes": None})
    assert calls == [("RINCON_A", None), ("RINCON_B", None)]


async def test_sleep_timer_with_no_speakers_present_does_nothing(h):
    calls = []

    async def spy(group_id, seconds):
        calls.append(group_id)

    h.fake.set_sleep_timer = spy
    c = await act(h, {"type": "sleep_timer", "speakers": ["RINCON_X"], "minutes": 10})
    assert calls == [] and c.skipped == ["RINCON_X"]


def test_sleep_timer_is_registered(h):
    spec = h.automations.registry.actions["sleep_timer"]
    assert spec.label == "Sleep timer"
    assert [f.name for f in spec.fields] == ["speakers", "minutes"]


def _grouping(h):
    return {g.coordinator_id: sorted(g.member_ids) for g in h.store.snapshot().groups.values()}


async def test_ungroup_without_speakers_splits_all_and_saves_grouping(h):
    await act(h, {"type": "group", "coordinator": "RINCON_A", "members": ["RINCON_B"]})
    await act(h, {"type": "ungroup"})
    assert _grouping(h) == {"RINCON_A": ["RINCON_A"], "RINCON_B": ["RINCON_B"],
                            "RINCON_C": ["RINCON_C"]}
    assert h.engine.saved_grouping == [("RINCON_A", ["RINCON_A", "RINCON_B"])]


async def test_restore_grouping_regroups_and_clears(h):
    await act(h, {"type": "group", "coordinator": "RINCON_A", "members": ["RINCON_B"]})
    await act(h, {"type": "ungroup", "speakers": []})
    await act(h, {"type": "restore_grouping"})
    assert h.store.snapshot().speakers["RINCON_B"].group_id == "RINCON_A"
    assert h.engine.saved_grouping == []


async def test_restore_grouping_with_nothing_saved_is_noop(h):
    await act(h, {"type": "restore_grouping"})
    assert _grouping(h)["RINCON_A"] == ["RINCON_A"]


async def test_restore_grouping_promotes_member_when_coordinator_is_gone(h):
    await act(h, {"type": "group", "coordinator": "RINCON_A",
                  "members": ["RINCON_B", "RINCON_C"]})
    await act(h, {"type": "ungroup"})
    h.fake.set_unavailable("RINCON_A")
    await act(h, {"type": "restore_grouping"})
    assert h.store.snapshot().speakers["RINCON_C"].group_id == "RINCON_B"
    assert h.engine.saved_grouping == []


async def test_restore_grouping_skips_group_left_with_one_speaker(h):
    await act(h, {"type": "group", "coordinator": "RINCON_A", "members": ["RINCON_B"]})
    await act(h, {"type": "ungroup"})
    h.fake.set_unavailable("RINCON_A")
    await act(h, {"type": "restore_grouping"})
    assert h.store.snapshot().speakers["RINCON_B"].group_id == "RINCON_B"


async def test_ungroup_with_nothing_grouped_keeps_saved_grouping(h):
    h.engine.saved_grouping = [("RINCON_A", ["RINCON_A", "RINCON_B"])]
    await act(h, {"type": "ungroup"})
    assert h.engine.saved_grouping == [("RINCON_A", ["RINCON_A", "RINCON_B"])]


async def test_ungroup_all_keeps_coordinators_in_place(h):
    await act(h, {"type": "group", "coordinator": "RINCON_A",
                  "members": ["RINCON_B", "RINCON_C"]})
    calls = []
    real = h.fake.ungroup

    async def spy(speaker_id):
        calls.append(speaker_id)
        await real(speaker_id)
    h.fake.ungroup = spy
    await act(h, {"type": "ungroup"})
    assert calls == ["RINCON_B", "RINCON_C"]


async def test_ungroup_with_speakers_saves_only_their_groups(h):
    await act(h, {"type": "group", "coordinator": "RINCON_A", "members": ["RINCON_B"]})
    await act(h, {"type": "ungroup", "speakers": ["RINCON_C"]})
    assert h.engine.saved_grouping == []


async def test_restore_grouping_keeps_unrestored_groups_on_failure(h):
    h.engine.saved_grouping = [("RINCON_A", ["RINCON_A", "RINCON_B"])]

    async def boom(coord, members):
        raise RuntimeError("speaker gone")
    h.fake.regroup = boom
    with pytest.raises(RuntimeError):
        await act(h, {"type": "restore_grouping"})
    assert h.engine.saved_grouping == [("RINCON_A", ["RINCON_A", "RINCON_B"])]
