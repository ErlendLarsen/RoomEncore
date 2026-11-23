import pytest

from roomencore.errors import (
    InvalidRequest,
    NotEditable,
    NotSupported,
    PlaylistChanged,
    ProviderAuthExpired,
    ProviderNotConnected,
    ServiceError,
    error_code,
)
from roomencore.music.model import Capability, Item, PlayTarget, make_ref, parse_ref


def test_ref_round_trip_keeps_colons_in_id():
    ref = make_ref("spotify", "track", "spotify:track:abc")
    assert parse_ref(ref) == ("spotify", "track", "spotify:track:abc")


def test_ref_round_trip_with_space():
    assert parse_ref("apple:playlist:p.A b") == ("apple", "playlist", "p.A b")


@pytest.mark.parametrize("bad", ["x", "apple:nope:1", "apple:track:", ":track:1"])
def test_bad_refs_raise_invalid_request(bad):
    with pytest.raises(InvalidRequest):
        parse_ref(bad)


@pytest.mark.parametrize(
    ("cls", "code"),
    [
        (ProviderNotConnected, (409, "provider_not_connected")),
        (ProviderAuthExpired, (409, "provider_auth_expired")),
        (NotSupported, (400, "not_supported")),
        (NotEditable, (403, "not_editable")),
        (PlaylistChanged, (409, "playlist_changed")),
        (ServiceError, (502, "service_error")),
    ],
)
def test_new_error_codes(cls, code):
    assert error_code(cls("x")) == code
    assert code[0] != 401


def test_item_to_json_drops_none_entry_id():
    item = Item(ref="apple:track:1", kind="track", title="T", provider="apple")
    data = item.to_json()
    assert "entry_id" not in data
    assert data["ref"] == "apple:track:1"
    assert data["playable"] is True
    with_entry = Item(ref="a:track:1", kind="track", title="T", entry_id="e1")
    assert with_entry.to_json()["entry_id"] == "e1"


def test_capability_values_and_play_target_default():
    assert Capability.PLAYLIST_EDIT == "playlist_edit"
    assert PlayTarget("u", "m").how == "enqueue"
