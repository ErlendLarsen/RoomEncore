"""The card's route policy: an explicit table, path checked before matching."""

from __future__ import annotations

import pytest

from custom_components.roomencore.policy import allowed

G = "/api/v1/groups/RINCON_A%3A12"

ANYONE = [
    ("GET", "/api/v1/state"),
    *[("POST", f"{G}/{action}") for action in
      ("play", "pause", "next", "previous", "seek", "volume", "play-mode")],
    *[("POST", f"/api/v1/rooms/RINCON_A/{action}") for action in ("volume", "mute", "ungroup")],
    ("PUT", "/api/v1/groups"),
    ("GET", f"{G}/queue"),
    ("GET", f"{G}/queue?offset=0&limit=100"),
    ("POST", f"{G}/queue"),
    ("DELETE", f"{G}/queue"),
    ("DELETE", f"{G}/queue/3"),
    ("POST", f"{G}/queue/move"),
    ("POST", f"{G}/queue/3/play"),
    ("GET", "/api/v1/music/search?q=AC%2FDC%20live&kinds=track%2Calbum&limit=20"),
    ("GET", "/api/v1/music/search?q=x"),
    ("GET", "/api/v1/music/albums/spotify/spotify%3Aalbum%3Aabc"),
    ("GET", "/api/v1/music/services"),
    ("GET", "/api/v1/library/favorites"),
    ("GET", "/api/v1/library/playlists"),
    ("POST", "/api/v1/library/playlists"),
    ("GET", "/api/v1/library/playlists/SQ%3A3/items"),
    ("GET", "/api/v1/library/playlists/SQ%3A3/items?offset=100&limit=100"),
    ("POST", "/api/v1/library/playlists/SQ%3A3/items"),
    ("GET", "/api/v1/scenes"),
    ("POST", "/api/v1/scenes/abc123/play"),
]

ADMIN = [
    ("POST", "/api/v1/music/services/spotify/link"),
    ("POST", "/api/v1/music/services/spotify/link/complete"),
    ("POST", "/api/v1/scenes"),
    ("PUT", "/api/v1/scenes/abc123"),
    ("DELETE", "/api/v1/scenes/abc123"),
]

DENIED = [
    # Review Focus #1: path tricks
    ("GET", "/api/v1/../x"),
    ("GET", "/api/v1/state/../ws"),
    ("GET", "/api/v1/%2e%2e/x"),
    ("GET", "/api/v1/%2E%2E/x"),
    ("GET", "/api/v1/groups/a%2fb/queue"),
    ("GET", "/api/v1/groups/a%2Fb/queue"),
    ("GET", "/api/v1/groups/a%5cb/queue"),
    ("POST", "/api/v1/groups/./play"),
    ("GET", "/api/v1/ws"),
    ("GET", "/api/v1/ws?token=x"),
    ("GET", "/api/v1/state?/../ws"),
    ("GET", "/api/v1/state?x=1"),
    ("GET", "/api/v1/music/search?q=x/../../ws"),
    ("GET", "/api/v1/music/search?q=x&next=/api/v1/ws"),
    ("GET", "/api/v1/music/search?q=x?y"),
    ("GET", "/api/v1/music/search?q=x&q=y"),
    ("GET", "/api/v1/music/search?token=abc"),
    ("GET", "/api/v1/music/search?q=%zz"),
    ("GET", "/api/v1/state#frag"),
    ("GET", "/api/v1//state"),
    ("GET", "/api/v1/state/"),
    ("GET", "/api/v1\\state"),
    ("GET", "/api/v1/groups/a\\b/queue"),
    ("GET", "/api/v1/groups/a%00b/queue"),
    ("POST", f"{G}/queue?x=1"),
    ("GET", "//evil.example/api/v1/state"),
    ("GET", "http://evil.example/api/v1/state"),
    ("GET", "/api/v1/state x"),
    ("GET", "/state"),
    ("GET", "/api/v2/state"),
    ("GET", "/api/v1/health"),
    ("GET", "/api/v1/art?u=http://x"),
    ("GET", ""),
    ("GET", "/api/v1/state\n"),
    ("GET", "/api/v1/state\r"),
    ("GET", "/api/v1/state\r\nX-Evil: 1"),
    ("GET", "/api/v1/music/search?q=x\n"),
    ("GET", "/api/v1/music/search?q=x\r"),
    ("GET", "/api/v1/music/search?q=x\t"),
    # unlisted routes and wrong methods
    ("DELETE", "/api/v1/state"),
    ("POST", "/api/v1/state"),
    ("GET", "/api/v1/groups/x/play"),
    ("GET", "/api/v1/music/services/spotify/link"),
    ("DELETE", "/api/v1/library/playlists/SQ%3A3"),
    ("DELETE", f"{G}/queue/-1"),
    ("POST", f"{G}/queue/x/play"),
    ("GET", "/api/v1/settings"),
    ("PATCH", "/api/v1/groups"),
]


@pytest.mark.parametrize(("method", "path"), ANYONE)
def test_anyone_routes(method: str, path: str) -> None:
    assert allowed(method, path, is_admin=False)
    assert allowed(method, path, is_admin=True)


@pytest.mark.parametrize(("method", "path"), ADMIN)
def test_admin_routes(method: str, path: str) -> None:
    assert not allowed(method, path, is_admin=False)
    assert allowed(method, path, is_admin=True)


@pytest.mark.parametrize(("method", "path"), DENIED)
def test_denied(method: str, path: str) -> None:
    assert not allowed(method, path, is_admin=True)
