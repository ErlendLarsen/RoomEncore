from roomencore.music.providers.smapi_library import LIBRARY_KINDS, library_root, match_library


def test_kinds_are_the_web_backend_names():
    assert LIBRARY_KINDS == ["playlists", "albums", "tracks"]


def test_matches_english_titles():
    found = match_library([("a", "Playlists"), ("b", "Albums"), ("c", "Liked Songs"),
                           ("d", "Artists")], [])
    assert found == {"playlists": "a", "albums": "b", "tracks": "c"}


def test_matches_by_id_when_titles_are_localised():
    found = match_library([("lib:playlists", "Spillelister"), ("lib:albums", "Album"),
                           ("lib:collection", "Likte sanger")], [])
    assert found == {"playlists": "lib:playlists", "albums": "lib:albums",
                     "tracks": "lib:collection"}


def test_library_children_win_over_root():
    root = [("root:playlists", "Featured playlists"), ("mylib", "Your Library")]
    lib = [("mylib:pl", "Playlists"), ("mylib:songs", "Songs")]
    assert match_library(root, lib) == {"playlists": "mylib:pl", "tracks": "mylib:songs"}


def test_first_match_wins_within_a_list():
    assert match_library([("x", "Playlists"), ("y", "More playlists")], []) == {"playlists": "x"}


def test_nothing_found():
    assert match_library([("x", "Browse"), ("y", "Podcasts")], []) == {}


def test_library_root_finds_the_library_container():
    assert library_root([("a", "Browse"), ("b", "Your Library")]) == "b"
    assert library_root([("a", "Browse"), ("root:mymusic", "Min musikk")]) == "root:mymusic"
    assert library_root([("a", "Browse")]) is None
