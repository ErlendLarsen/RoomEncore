import json

from roomencore.sonos.queue_memory import ResumeMemory


def test_removing_earlier_rows_shifts_the_position():
    m = ResumeMemory()
    m["g"] = 5
    m.removed("g", 2, 3)
    assert m["g"] == 4
    m.removed("g", 0, 2)
    assert m["g"] == 2


def test_removing_later_rows_leaves_it():
    m = ResumeMemory()
    m["g"] = 2
    m.removed("g", 3, 6)
    assert m["g"] == 2


def test_removing_a_range_around_it_lands_on_the_range_start():
    m = ResumeMemory()
    m["g"] = 4
    m.removed("g", 2, 6)
    assert m["g"] == 2


def test_moving_rows_across_it_shifts_it():
    m = ResumeMemory()
    m["g"] = 3
    m.moved("g", 0, 5)  # an earlier row jumps past it
    assert m["g"] == 2
    m.moved("g", 5, 0)  # and a later one jumps before it
    assert m["g"] == 3


def test_moving_the_remembered_row_follows_it():
    m = ResumeMemory()
    m["g"] = 3
    m.moved("g", 3, 7)
    assert m["g"] == 7


def test_unknown_group_is_ignored():
    m = ResumeMemory()
    m.removed("nope", 0, 1)
    m.moved("nope", 0, 1)
    assert "nope" not in m


def test_survives_a_restart(tmp_path):
    path = tmp_path / "resume.json"
    m = ResumeMemory(path)
    m["g"] = 4
    m.removed("g", 0, 1)
    assert ResumeMemory(path)["g"] == 3
    m.pop("g")
    assert ResumeMemory(path) == {}


def test_a_corrupt_or_unwritable_file_is_ignored(tmp_path):
    bad = tmp_path / "resume.json"
    bad.write_text("{nope")
    assert ResumeMemory(bad) == {}
    bad.write_text(json.dumps({"g": "x", "h": 2}))
    assert ResumeMemory(bad) == {"h": 2}
    blocked = ResumeMemory(tmp_path / "file" / "sub" / "resume.json")
    (tmp_path / "file").write_text("")
    blocked["g"] = 1  # must not raise
    assert blocked["g"] == 1
