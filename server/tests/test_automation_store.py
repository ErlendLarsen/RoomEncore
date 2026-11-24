import pytest

from roomencore.automations.model import Automation
from roomencore.automations.registry import Field, Registry, TypeSpec
from roomencore.automations.store import AutomationStore
from roomencore.db import open_db
from roomencore.errors import InvalidRequest, NotFound


def registry():
    reg = Registry()
    reg.add("triggers", TypeSpec("time", "Time", [
        Field("at", "time"), Field("weekdays", "weekdays", required=False)]))
    reg.add("conditions", TypeSpec("room_playing", "Room playing", [
        Field("room", "room"), Field("playing", "bool")]))
    reg.add("actions", TypeSpec("wait", "Wait", [Field("seconds", "number", min=0, max=3600)]))
    return reg


def draft(name="Morning kitchen", **kw):
    base = {
        "name": name,
        "triggers": [{"type": "time", "at": "07:00", "weekdays": [0, 1]}],
        "conditions": [{"type": "room_playing", "room": "RINCON_B", "playing": False}],
        "actions": [{"type": "wait", "seconds": 5}],
    }
    base.update(kw)
    return base


@pytest.fixture
def store(tmp_path):
    return AutomationStore(open_db(tmp_path / "roomencore.db"), registry())


def test_crud_round_trip(store):
    a = store.create(draft())
    assert a == Automation(
        id="morning-kitchen", name="Morning kitchen", enabled=True, cooldown_s=60,
        triggers=draft()["triggers"], conditions=draft()["conditions"],
        actions=draft()["actions"])
    assert store.create(draft()).id == "morning-kitchen-2"
    assert [x.id for x in store.list()] == ["morning-kitchen", "morning-kitchen-2"]
    updated = store.update(a.id, draft("Renamed", cooldown_s=0, enabled=False))
    assert (updated.name, updated.cooldown_s, updated.enabled) == ("Renamed", 0, False)
    assert store.set_enabled(a.id, True).enabled is True
    store.delete(a.id)
    with pytest.raises(NotFound):
        store.get(a.id)
    with pytest.raises(NotFound):
        store.delete(a.id)


def test_to_dict_from_dict_round_trip(store):
    a = store.create(draft())
    assert Automation.from_dict(a.to_dict()) == a


def test_unknown_trigger_type_rejected(store):
    with pytest.raises(InvalidRequest):
        store.create(draft(triggers=[{"type": "nope"}]))


def test_empty_actions_rejected(store):
    with pytest.raises(InvalidRequest):
        store.create(draft(actions=[]))


def test_wait_over_limit_rejected(store):
    with pytest.raises(InvalidRequest):
        store.create(draft(actions=[{"type": "wait", "seconds": 4000}]))


@pytest.mark.parametrize("bad", [
    {"name": " "},
    {"cooldown_s": -1},
    {"triggers": [{"type": "time", "at": "25:00"}]},
    {"triggers": [{"type": "time", "at": "07:00", "weekdays": [7]}]},
    {"triggers": [{"type": "time"}]},
    {"conditions": [{"type": "room_playing", "room": "", "playing": True}]},
])
def test_field_validation(store, bad):
    with pytest.raises(InvalidRequest):
        store.create(draft(**bad))


def test_runs_trimmed_to_newest_50(store):
    a = store.create(draft())
    for i in range(55):
        store.add_run(a.id, "time", i % 2 == 0, None if i % 2 == 0 else "boom", float(i))
    runs = store.runs(a.id)
    assert len(runs) == 50
    assert runs[0]["at"] == 54.0 and runs[-1]["at"] == 5.0
    assert runs[0] == {"at": 54.0, "trigger": "time", "ok": True, "error": None}
    assert store.last_run(a.id)["at"] == 54.0


def test_delete_removes_runs(store):
    a = store.create(draft())
    store.add_run(a.id, "manual", True, None, 1.0)
    store.delete(a.id)
    assert store.runs(a.id) == []
