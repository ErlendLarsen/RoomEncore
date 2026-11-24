import pytest

from roomencore.automations.sources import kind_of


@pytest.mark.parametrize(("uri", "kind"), [
    ("x-sonos-htastream:RINCON_A:spdif", "tv"),
    ("x-rincon-stream:RINCON_A", "line_in"),
    ("x-sonosapi-stream:s1?sid=254", "radio"),
    ("x-rincon-mp3radio://example/stream", "radio"),
    ("aac://example/stream", "radio"),
    ("hls-radio://example", "radio"),
    ("x-sonosapi-radio:abc", "radio"),
    ("x-sonos-spotify:spotify%3atrack%3a1", "service"),
    ("x-file-cifs://nas/song.flac", "service"),
    (None, None),
    ("", None),
])
def test_kind_of(uri, kind):
    assert kind_of(uri) == kind
