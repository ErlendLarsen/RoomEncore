import hashlib
import sqlite3

import pytest

from roomencore.db import open_db
from roomencore.party.store import PartyStore


@pytest.fixture
def store(tmp_path):
    return PartyStore(open_db(tmp_path / "t.db"))


def start(store, **kw):
    return store.start("RINCON_A", "spotify", **{"approval": True, "max_waiting": 3,
                                                  "max_total": None, **kw})


def add(store, guest, uri="u1", status="pending"):
    return store.add_request(guest.id, "spotify:track:1", "Song", "Artist", None, uri, status)


def test_no_party_by_default(store):
    assert store.get() is None


def test_start_and_get(store):
    party = start(store, max_total=10)
    assert store.get() == party
    assert (party.group_id, party.service, party.approval) == ("RINCON_A", "spotify", True)
    assert (party.max_waiting, party.max_total) == (3, 10)
    assert len(party.code) >= 20


def test_start_replaces_party_and_guests(store):
    first = start(store)
    guest, _ = store.add_guest("Ann")
    second = start(store)
    assert second.code != first.code
    assert store.guests() == [] and store.guest_requests(guest.id) == []


def test_update_settings_keeps_guests(store):
    start(store)
    guest, _ = store.add_guest("Ann")
    party = store.update(approval=False, max_waiting=5, max_total=None, group_id="RINCON_B")
    assert (party.approval, party.max_waiting, party.group_id) == (False, 5, "RINCON_B")
    assert store.guests() == [guest]


def test_stop_deletes_everything(store):
    start(store)
    guest, _ = store.add_guest("Ann")
    add(store, guest)
    store.stop()
    assert store.get() is None and store.guests() == [] and store.requests() == []


def test_rotate_code_keeps_guests(store):
    old = start(store)
    guest, token = store.add_guest("Ann")
    assert store.rotate_code().code != old.code
    assert store.guest_by_token(token) == guest


def test_guest_token_stored_hashed(store):
    start(store)
    guest, token = store.add_guest("Ann")
    assert store.guest_by_token(token) == guest
    assert store.guest_by_token("nope") is None
    rows = store._conn.execute("SELECT token_hash FROM party_guests").fetchall()
    assert rows == [(hashlib.sha256(token.encode()).hexdigest(),)]


def test_block_rejects_pending_only(store):
    start(store)
    ann, _ = store.add_guest("Ann")
    bob, _ = store.add_guest("Bob")
    pending, queued, other = add(store, ann), add(store, ann, "u2", "queued"), add(store, bob)
    store.set_blocked(ann.id, True)
    assert store.guest_by_id(ann.id).blocked
    assert store.request(pending.id).status == "rejected"
    assert store.request(queued.id).status == "queued"
    assert store.request(other.id).status == "pending"
    store.set_blocked(ann.id, False)
    assert not store.guest_by_id(ann.id).blocked


def test_requests_newest_first_and_limited(store):
    start(store)
    guest, _ = store.add_guest("Ann")
    made = [add(store, guest, f"u{i}") for i in range(5)]
    assert [r.id for r in store.requests(limit=3)] == [r.id for r in reversed(made)][:3]
    assert len(store.guest_requests(guest.id)) == 5


def test_set_status(store):
    start(store)
    guest, _ = store.add_guest("Ann")
    req = add(store, guest)
    assert store.set_status(req.id, "queued").status == "queued"
    assert store.request(req.id).status == "queued"
    assert store.request(999) is None


def test_survives_reopen(tmp_path):
    path = tmp_path / "t.db"
    party = start(PartyStore(open_db(path)))
    assert PartyStore(open_db(path)).get() == party
    assert isinstance(sqlite3.connect(path), sqlite3.Connection)
