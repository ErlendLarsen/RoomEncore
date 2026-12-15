import sqlite3
import time

import pytest

from roomencore.db import open_db
from roomencore.history import store as store_mod
from roomencore.history.store import HistoryStore, Play

DAY = 86400


@pytest.fixture
def conn(tmp_path) -> sqlite3.Connection:
    return open_db(tmp_path / "t.db")


def play(at: float, ref: str = "r1", speakers=("RINCON_A",), group_id: str = "g1",
         origin: str = "roomencore") -> Play:
    return Play(at=at, ref=ref, kind="album", title=f"T {ref}", provider="p",
                group_id=group_id, speakers=tuple(speakers), origin=origin)


def test_add_and_recent_distinct_newest_first(conn):
    s = HistoryStore(conn, clock=lambda: 1000.0)
    s.add(play(100, "a"))
    s.add(play(200, "b"))
    s.add(play(300, "a"))
    out = s.recent(10)
    assert [p.ref for p in out] == ["a", "b"]
    assert out[0].at == 300
    assert out[0].speakers == ("RINCON_A",)


def test_recent_speaker_filter(conn):
    s = HistoryStore(conn, clock=lambda: 1000.0)
    s.add(play(100, "a", speakers=("RINCON_A",)))
    s.add(play(200, "b", speakers=("RINCON_A", "RINCON_B")))
    assert [p.ref for p in s.recent(10, speaker_id="RINCON_B")] == ["b"]


def test_recent_limit(conn):
    s = HistoryStore(conn, clock=lambda: 1000.0)
    for i in range(5):
        s.add(play(100 + i, f"r{i}"))
    assert [p.ref for p in s.recent(2)] == ["r4", "r3"]


def test_prune_by_age(conn):
    now = 200 * DAY
    s = HistoryStore(conn, clock=lambda: now)
    s.add(play(now - 181 * DAY, "old"))
    s.add(play(now - 179 * DAY, "new"))
    assert [p.ref for p in s.plays_since(0)] == ["new"]


def test_prune_by_count(conn, monkeypatch):
    monkeypatch.setattr(store_mod, "MAX_ROWS", 3)
    s = HistoryStore(conn, clock=lambda: 1000.0)
    for i in range(5):
        s.add(play(100 + i, f"r{i}"))
    assert s.prune(1000.0) >= 0
    assert [p.ref for p in s.plays_since(0)] == ["r2", "r3", "r4"]


def test_add_prunes_at_most_hourly(conn):
    now = [1000.0]
    s = HistoryStore(conn, clock=lambda: now[0])
    calls: list[float] = []
    real = s.prune
    s.prune = lambda t: (calls.append(t), real(t))[1]  # type: ignore[method-assign]
    s.add(play(1000, "a"))
    now[0] = 1010.0
    s.add(play(1010, "b"))
    assert len(calls) == 1
    now[0] = 1000.0 + 3601
    s.add(play(now[0], "c"))
    assert len(calls) == 2


def test_clear(conn):
    s = HistoryStore(conn, clock=lambda: 1000.0)
    s.add(play(100))
    s.clear()
    assert s.recent(10) == []


def test_add_after_clear_drops_play_started_before_it(conn):
    s = HistoryStore(conn, clock=lambda: 1000.0)
    s.clear()
    s.add(play(999))
    assert s.recent(10) == []
    s.add(play(1001))
    assert len(s.recent(10)) == 1


def test_latest_and_latest_for(conn):
    s = HistoryStore(conn, clock=lambda: 1000.0)
    s.add(play(100, "a", group_id="g1"))
    s.add(play(200, "b", group_id="g1", origin="external"))
    s.add(play(300, "a", group_id="g2"))
    assert s.latest("g1").ref == "b"
    assert s.latest("g1", origin="roomencore").ref == "a"
    assert s.latest("g3") is None
    assert s.latest_for("a", "g1").at == 100
    assert s.latest_for("b", "g2") is None


def test_play_to_item():
    p = Play(at=1, ref="x:y", kind="album", title="T", provider="prov", group_id="g",
             speakers=("R",), origin="external", subtitle="S", art_url="u")
    i = p.to_item()
    assert (i.ref, i.kind, i.title, i.subtitle, i.art_url, i.provider) == (
        "x:y", "album", "T", "S", "u", "prov")


def test_recent_speaker_uses_newest_play_in_that_speaker(conn):
    s = HistoryStore(conn, clock=lambda: 1000.0)
    s.add(play(100, "x", speakers=("RINCON_A",)))
    s.add(play(200, "x", speakers=("RINCON_B",)))
    out = s.recent(10, speaker_id="RINCON_A")
    assert [(p.ref, p.at) for p in out] == [("x", 100)]


def test_old_rows_with_raw_id_title_read_as_label(conn):
    h = HistoryStore(conn)
    ref = "spotify:album:spotify:album:06Cv"
    h.add(Play(at=time.time(), ref=ref, kind="album", title="spotify:album:06Cv",
               provider="spotify", group_id="g1", speakers=("RINCON_A",), origin="roomencore"))
    assert h.recent(5)[0].title == "Spotify album"
