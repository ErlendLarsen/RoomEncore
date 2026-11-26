from collections import Counter

import pytest

from roomencore.errors import LimitReached, error_code
from roomencore.party.limits import check
from roomencore.party.model import Party, PartyRequest

PARTY = Party("g", "spotify", "c", True, 2, 3, 0.0)


def req(i, status, uri=None):
    return PartyRequest(i, 1, "r", "t", None, None, uri or f"u{i}", status, 0.0)


def test_under_limits_passes():
    check(PARTY, [req(1, "queued"), req(2, "rejected")], Counter(["u1"]))


def test_pending_counts_as_waiting():
    with pytest.raises(LimitReached) as exc:
        check(PARTY, [req(1, "pending"), req(2, "pending")], Counter())
    assert exc.value.code == "limit_waiting"
    assert error_code(exc.value) == (422, "limit_waiting")


def test_queued_counts_only_while_upcoming():
    mine = [req(1, "queued"), req(2, "queued")]
    with pytest.raises(LimitReached):
        check(PARTY, mine, Counter(["u1", "u2"]))
    check(PARTY, mine, Counter(["u2"]))  # u1 started playing, so a slot is free


def test_total_limit_counts_pending_and_queued():
    mine = [req(1, "queued"), req(2, "queued"), req(3, "pending")]
    with pytest.raises(LimitReached) as exc:
        check(Party("g", "s", "c", True, 20, 3, 0.0), mine, Counter())
    assert error_code(exc.value) == (422, "limit_total")
    assert "3" in str(exc.value)


def test_no_total_cap():
    check(Party("g", "s", "c", True, 20, None, 0.0), [req(i, "queued") for i in range(50)],
          Counter())


def test_rejected_and_removed_do_not_count():
    check(PARTY, [req(1, "rejected"), req(2, "removed"), req(3, "rejected")],
          Counter(["u1", "u2", "u3"]))


def test_a_song_requested_again_counts_once_per_upcoming_copy():
    mine = [req(1, "queued", "u"), req(2, "queued", "u")]  # first copy already played
    check(PARTY, mine, Counter({"u": 1}))
    with pytest.raises(LimitReached):
        check(PARTY, mine, Counter({"u": 2}))
