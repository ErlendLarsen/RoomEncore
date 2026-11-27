import sqlite3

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
    reg.add("conditions", TypeSpec("speaker_playing", "Speaker playing", [
        Field("speaker", "speaker"), Field("playing", "bool")]))
    reg.add("actions", TypeSpec("wait", "Wait", [Field("seconds", "number", min=0, max=3600)]))
    return reg


def draft(name="Morning kitchen", **kw):
    base = {
        "name": name,
        "triggers": [{"type": "time", "at": "07:00", "weekdays": [0, 1]}],
        "conditions": [{"type": "speaker_playing", "speaker": "RINCON_B", "playing": False}],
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
    {"conditions": [{"type": "speaker_playing", "speaker": "", "playing": True}]},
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
    assert runs[0] == {"at": 54.0, "trigger": "time", "ok": True, "error": None,
                       "skipped": None}
    assert store.last_run(a.id)["at"] == 54.0


def test_delete_removes_runs(store):
    a = store.create(draft())
    store.add_run(a.id, "manual", True, None, 1.0)
    store.delete(a.id)
    assert store.runs(a.id) == []


def test_skip_row_shape(store):
    a = store.create(draft())
    store.add_skip(a.id, "time", "cooldown, 30 s left", 5.0)
    assert store.runs(a.id) == [{"at": 5.0, "trigger": "time", "ok": False, "error": None,
                                 "skipped": "cooldown, 30 s left"}]


def test_skips_do_not_push_out_real_runs(store):
    a = store.create(draft())
    for i in range(10):
        store.add_run(a.id, "time", True, None, float(i))
    for i in range(60):
        store.add_skip(a.id, "time", "cooldown", 100.0 + i)
    runs = store.runs(a.id, 200)
    assert len(runs) == 60
    assert sum(r["skipped"] is None for r in runs) == 10
    store.add_run(a.id, "time", True, None, 200.0)
    for i in range(60):
        store.add_run(a.id, "time", True, None, 300.0 + i)
    store.add_skip(a.id, "time", "cooldown", 400.0)
    runs = store.runs(a.id, 200)
    assert sum(r["skipped"] is None for r in runs) == 50
    assert sum(r["skipped"] is not None for r in runs) == 50


def test_runs_limit_spans_both_kinds_newest_first(store):
    a = store.create(draft())
    store.add_run(a.id, "time", True, None, 1.0)
    store.add_skip(a.id, "time", "x", 2.0)
    assert [r["at"] for r in store.runs(a.id)] == [2.0, 1.0]
    assert [r["at"] for r in store.runs(a.id, 1)] == [2.0]


def test_last_run_ignores_newer_skip(store):
    a = store.create(draft())
    store.add_run(a.id, "time", True, None, 1.0)
    store.add_skip(a.id, "time", "x", 2.0)
    assert store.last_run(a.id)["at"] == 1.0
    assert store.last_run("nope") is None


def test_delete_removes_skips(store):
    a = store.create(draft())
    store.add_skip(a.id, "time", "x", 1.0)
    store.delete(a.id)
    assert store.runs(a.id) == []


def test_previous_schema_db_gains_skipped_column(tmp_path):
    from roomencore import db
    path = tmp_path / "old.db"
    conn = sqlite3.connect(path)
    conn.execute("CREATE TABLE schema_version (version INTEGER NOT NULL)")
    for v, sql in enumerate(db.MIGRATIONS[:-1], start=1):
        conn.execute(sql)
        conn.execute("INSERT INTO schema_version (version) VALUES (?)", (v,))
    conn.commit()
    conn.close()
    cols = [r[1] for r in db.open_db(path).execute("PRAGMA table_info(automation_runs)")]
    assert "skipped" in cols


def test_duplicate_copies_disabled_with_new_id(store):
    orig = store.create(draft(enabled=True, cooldown_s=7))
    copy = store.duplicate(orig.id)
    assert copy.id != orig.id
    assert copy.name == "Morning kitchen copy"
    assert copy.enabled is False
    assert (copy.triggers, copy.conditions, copy.actions, copy.cooldown_s) == (
        orig.triggers, orig.conditions, orig.actions, orig.cooldown_s)
    assert store.get(orig.id) == orig


def test_duplicate_twice_gives_distinct_ids(store):
    orig = store.create(draft())
    ids = {orig.id, store.duplicate(orig.id).id, store.duplicate(orig.id).id}
    assert len(ids) == 3


def test_duplicate_unknown_is_not_found(store):
    with pytest.raises(NotFound):
        store.duplicate("nope")
