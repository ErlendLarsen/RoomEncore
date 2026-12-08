"""The card's route policy: an explicit table, path checked before matching."""

from __future__ import annotations

import pytest

from custom_components.roomencore.policy import allowed

G = "/api/v1/groups/RINCON_A%3A12"
# refs as the card sends them (encodeURIComponent); Sonos favourite ids carry a slash
SP = "spotify%3Aplaylist%3Aspotify%3Aplaylist%3Aabc"
FAV = "sonos%3Afavorite%3Afav%3AFV%3A2%2F14"

ANYONE = [
    ("GET", "/api/v1/state"),
    *[("POST", f"{G}/{action}") for action in
      ("play", "pause", "next", "previous", "seek", "volume", "play-mode")],
    *[("POST", f"/api/v1/speakers/RINCON_A/{action}") for action in ("volume", "mute", "ungroup")],
    ("PUT", "/api/v1/groups"),
    ("POST", f"{G}/crossfade"),
    ("POST", f"{G}/sleep-timer"),
    ("POST", "/api/v1/speakers/RINCON_A/eq"),
    ("GET", f"{G}/queue"),
    ("GET", f"{G}/queue?offset=0&limit=100"),
    ("POST", f"{G}/queue"),
    ("DELETE", f"{G}/queue"),
    ("DELETE", f"{G}/queue/3"),
    ("POST", f"{G}/queue/move"),
    ("POST", f"{G}/queue/3/play"),
    ("POST", f"{G}/radio"),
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
    # music providers (0.5.x)
    ("GET", "/api/v1/search?q=AC%2FDC&kinds=track%2Calbum&providers=spotify%2Capple&limit=10"),
    ("GET", "/api/v1/search?q=x"),
    ("GET", "/api/v1/search/more?provider=spotify&kind=track&q=x&cursor=abc&limit=50"),
    ("GET", "/api/v1/search/more?provider=spotify&kind=track&q=x&cursor=abc"),
    ("GET", "/api/v1/music/providers"),
    ("GET", "/api/v1/music/home"),
    ("GET", f"/api/v1/music/items/{SP}"),
    ("GET", f"/api/v1/music/items/{FAV}"),
    ("GET", f"/api/v1/music/items/{SP}/children"),
    ("GET", f"/api/v1/music/items/{SP}/children?cursor=abc"),
    ("GET", f"/api/v1/music/items/{SP}/links"),
    ("GET", f"/api/v1/music/artists/{SP}"),
    ("GET", "/api/v1/music/spotify/library/playlist"),
    ("GET", "/api/v1/music/spotify/library/album?cursor=abc"),
    ("POST", f"{G}/queue/items"),
    ("POST", "/api/v1/music/spotify/playlists"),
    ("POST", f"/api/v1/music/playlists/{SP}/items"),
    ("DELETE", f"/api/v1/music/playlists/{SP}/items"),
    ("PUT", f"/api/v1/music/playlists/{SP}/order"),
    ("PATCH", f"/api/v1/music/playlists/{SP}"),
    ("PUT", f"/api/v1/music/library/{SP}"),
    ("DELETE", f"/api/v1/music/library/{SP}"),
    ("GET", "/api/v1/automations"),
    ("GET", "/api/v1/automations/catalog"),
    ("GET", "/api/v1/automations/a1"),
    ("GET", "/api/v1/automations/a1/runs"),
    ("POST", "/api/v1/automations/a1/run"),
    ("PUT", "/api/v1/automations/a1/enabled"),
    ("PUT", "/api/v1/settings/away"),
    ("POST", "/api/v1/automations/a1/test"),
    ("GET", "/api/v1/settings"),
    ("GET", "/api/v1/settings/timezones"),
    ("GET", "/api/v1/history/recent"),
    ("GET", "/api/v1/history/recent?limit=10&speaker_id=RINCON_A"),
    ("GET", "/api/v1/suggestions"),
    ("GET", "/api/v1/suggestions?limit=10&speaker_id=RINCON_A"),
    ("GET", "/api/v1/media"),
    ("GET", "/api/v1/media?sections=favorites&limit=3&speaker_id=r"),
    ("GET", "/api/v1/media?sections=favorites%2Crecent&limit=5"),
    # party (M6.4): moderating is for anyone
    ("GET", "/api/v1/party"),
    ("POST", "/api/v1/party/requests/7/approve"),
    ("POST", "/api/v1/party/requests/7/reject"),
    ("DELETE", "/api/v1/party/requests/7"),
    ("PUT", "/api/v1/party/guests/3"),
]

ADMIN = [
    ("POST", "/api/v1/automations"),
    ("POST", "/api/v1/automations/a1/duplicate"),
    ("POST", "/api/v1/automations/test"),
    ("PUT", "/api/v1/automations/a1"),
    ("DELETE", "/api/v1/automations/a1"),
    ("PUT", "/api/v1/settings/location"),
    ("PUT", "/api/v1/settings/country"),
    ("DELETE", "/api/v1/history"),
    ("PUT", "/api/v1/settings/history"),
    ("PUT", "/api/v1/settings/public-url"),
    ("POST", "/api/v1/music/services/spotify/link"),
    ("POST", "/api/v1/music/services/spotify/link/complete"),
    ("POST", "/api/v1/scenes"),
    ("PUT", "/api/v1/scenes/abc123"),
    ("DELETE", "/api/v1/scenes/abc123"),
    ("POST", "/api/v1/music/accounts/spotify/connect"),
    ("POST", "/api/v1/music/accounts/apple/complete"),
    ("DELETE", "/api/v1/music/accounts/spotify"),
    ("DELETE", "/api/v1/music/accounts/spotify?which=web"),
    ("DELETE", f"/api/v1/music/playlists/{SP}"),
    # party (M6.4): starting, changing, ending and a new code are admin
    ("PUT", "/api/v1/party"),
    ("DELETE", "/api/v1/party"),
    ("POST", "/api/v1/party/code"),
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
    ("GET", "/api/v1/settings/secret"),
    ("GET", "/api/v1/history/recent?x=1"),
    ("GET", "/api/v1/history/recent?room_id=RINCON_A"),
    ("GET", "/api/v1/suggestions?room_id=RINCON_A"),
    ("GET", "/api/v1/media?room_id=RINCON_A"),
    ("POST", "/api/v1/rooms/RINCON_A/volume"),
    ("GET", "/api/v1/suggestions?x=1"),
    ("GET", "/api/v1/media?x=1"),
    ("GET", "/api/v1/media?sections=favorites&token=abc"),
    ("POST", "/api/v1/media"),
    ("GET", "/api/v1/history"),
    ("DELETE", "/api/v1/settings/location"),
    ("GET", "/api/v1/automations/a1/runs?limit=5"),
    ("DELETE", "/api/v1/automations/a1/run"),
    ("PATCH", "/api/v1/groups"),
    # ref routes: an encoded slash is fine inside a ref, dot segments and other escapes are not
    ("GET", "/api/v1/music/items/a%2F..%2F..%2Fstate"),
    ("GET", "/api/v1/music/items/a%2f..%2fstate/children"),
    ("GET", "/api/v1/music/items/a%2E%2E"),
    ("GET", "/api/v1/music/items/a%5Cb"),
    ("GET", "/api/v1/music/items/a%2Fb/children/x"),
    ("GET", f"/api/v1/music/items/{SP}?x=1"),
    ("POST", f"/api/v1/music/artists/{SP}"),
    ("GET", f"/api/v1/music/artists/{SP}/x"),
    ("GET", "/api/v1/music/spotify%2Fx/library/playlist"),
    ("GET", "/api/v1/music/spotify/library/playlist?cursor=a&cursor=b"),
    ("GET", "/api/v1/search?q=x&token=y"),
    ("GET", "/api/v1/search/more?provider=spotify&kind=track&q=x&cursor=a&next=b"),
    ("POST", f"{G}/queue/items?x=1"),
    ("GET", f"{G}/radio"),
    ("POST", f"{G}/radio?x=1"),
    ("GET", f"/api/v1/music/playlists/{SP}"),
    ("DELETE", "/api/v1/music/accounts/spotify?which=web&x=1"),
    # party: pairing and guest routes never go through HA (token leak paths)
    ("POST", "/api/v1/pairing"),
    ("POST", "/api/v1/pairing/claim"),
    ("GET", "/api/v1/pairing"),
    ("DELETE", "/api/v1/pairing/abc"),
    ("POST", "/api/v1/party/join"),
    ("GET", "/api/v1/guest/party"),
    ("GET", "/api/v1/guest/search?q=x"),
    ("POST", "/api/v1/guest/requests"),
    ("GET", "/api/v1/party?x=1"),
    ("POST", "/api/v1/party"),
    ("GET", "/api/v1/party/code"),
    ("POST", "/api/v1/party/requests/x/approve"),
    ("GET", "/api/v1/party/requests/7"),
    ("DELETE", "/api/v1/party/guests/3"),
    ("POST", "/api/v1/party/requests/7/approve?x=1"),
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
