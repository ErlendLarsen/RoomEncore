import math
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from roomencore.history.store import Play
from roomencore.history.suggest import suggest

OSLO = ZoneInfo("Europe/Oslo")
NOW_DT = datetime(2026, 11, 25, 8, 0, tzinfo=OSLO)  # Wednesday
NOW = NOW_DT.timestamp()


def _p(ref, dt, speakers=("R1",), title="T"):
    return Play(at=dt.timestamp(), ref=ref, kind="album", title=title, provider="p",
                group_id="g", speakers=tuple(speakers), origin="roomencore")


def _days(ref, hour, minute, days_ago, **kw):
    return [_p(ref, (NOW_DT - timedelta(days=d)).replace(hour=hour, minute=minute), **kw)
            for d in days_ago]


def test_needs_two_distinct_days():
    same = [_p("a", NOW_DT - timedelta(days=1)), _p("a", NOW_DT - timedelta(days=1, minutes=5))]
    assert suggest(same, NOW, OSLO, 10) == []
    assert len(suggest(same + [_p("a", NOW_DT - timedelta(days=2))], NOW, OSLO, 10)) == 1


def test_time_window_weights():
    plays = (_days("A", 8, 30, [1, 2]) + _days("B", 9, 45, [1, 2]) + _days("C", 11, 0, [1, 2]))
    res = suggest(plays, NOW, OSLO, 10)
    assert [s.play.ref for s in res] == ["A", "B"]
    assert res[1].score == pytest.approx(res[0].score / 2, rel=0.05)


def test_wraps_midnight():
    now = datetime(2026, 11, 25, 23, 30, tzinfo=OSLO)
    plays = [_p("A", (now - timedelta(days=d)).replace(hour=0, minute=15)) for d in (1, 2)]
    res = suggest(plays, now.timestamp(), OSLO, 10)
    assert len(res) == 1
    assert res[0].score > 0.8


def test_weekday_beats_weekend():
    # now Wed 08:00. Weekdays: Tue 24, Mon 23. Weekend: Sun 22, Sat 21.
    a = [_p("A", datetime(2026, 11, d, 8, 0, tzinfo=OSLO)) for d in (24, 23)]
    b = [_p("B", datetime(2026, 11, d, 8, 0, tzinfo=OSLO)) for d in (22, 21)]
    res = suggest(a + b, NOW, OSLO, 10)
    assert [s.play.ref for s in res] == ["A", "B"]
    # weekend plays are 2 days older: recency exp(-2/30) on top of the 0.4 day weight
    assert res[1].score == pytest.approx(0.4 * res[0].score * math.exp(-2 / 30), rel=0.02)


def test_older_than_90_days_ignored():
    assert suggest(_days("A", 8, 0, [91, 92]), NOW, OSLO, 10) == []
    assert len(suggest(_days("A", 8, 0, [80, 85]), NOW, OSLO, 10)) == 1


def test_future_plays_ignored():
    assert suggest(_days("A", 8, 0, [-1, -2]), NOW, OSLO, 10) == []


def test_exclude_refs():
    plays = _days("A", 8, 0, [1, 2]) + _days("B", 8, 0, [1, 2])
    res = suggest(plays, NOW, OSLO, 10, exclude_refs={"A"})
    assert [s.play.ref for s in res] == ["B"]


def test_speaker_filter():
    plays = _days("A", 8, 0, [1, 2], speakers=("R1",)) + _days("B", 8, 0, [1, 2], speakers=("R2",))
    assert [s.play.ref for s in suggest(plays, NOW, OSLO, 10, speaker_id="R2")] == ["B"]
    assert len(suggest(plays, NOW, OSLO, 10)) == 2


def test_limit():
    plays = [p for r in "ABC" for p in _days(r, 8, 0, [1, 2])]
    assert len(suggest(plays, NOW, OSLO, 2)) == 2


def test_timezone_conversion():
    utc = [datetime(2026, 11, d, 7, 0, tzinfo=UTC) for d in (23, 24)]
    plays = [_p("A", dt) for dt in utc]
    res = suggest(plays, NOW, OSLO, 10)  # 07:00 UTC = 08:00 Oslo
    assert len(res) == 1
    now_utc = datetime(2026, 11, 25, 8, 0, tzinfo=UTC).timestamp()
    res_utc = suggest(plays, now_utc, UTC, 10)  # 60 min away
    assert len(res_utc) == 1
    assert res_utc[0].score == pytest.approx(res[0].score, rel=0.1)
    now_late = datetime(2026, 11, 25, 11, 0, tzinfo=OSLO).timestamp()  # 180 min away
    assert suggest(plays, now_late, OSLO, 10) == []


def test_display_from_newest_row():
    plays = [_p("A", NOW_DT - timedelta(days=2), title="old"),
             _p("A", NOW_DT - timedelta(days=1), title="new")]
    assert suggest(plays, NOW, OSLO, 10)[0].play.title == "new"
