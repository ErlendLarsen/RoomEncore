"""Which server routes the card may reach through HA, and who may use them.

One explicit table, not a prefix. The path is checked as sent and forwarded unchanged,
so what is matched is what the server gets. Anything not listed is denied.
"""

from __future__ import annotations

import re
from urllib.parse import parse_qsl

API = "/api/v1"
ID = r"[^/]+"
# A music ref (`provider:kind:id`) as one encoded segment. Ids may hold an encoded slash
# (Sonos favourites like `FV:2/14`), so routes that take one accept %2F; see `allowed`.
REF = r"[^/]+"
POS = r"\d+"
PAGE = frozenset({"offset", "limit"})
CURSOR = frozenset({"cursor"})

# (method, path after /api/v1 as an anchored regex, admin only, allowed query keys)
ROUTES: list[tuple[str, re.Pattern[str], bool, frozenset[str]]] = [
    (method, re.compile(path), admin, query)  # always used with fullmatch
    for method, path, admin, query in [
        ("GET", "/state", False, frozenset()),
        ("POST", rf"/groups/{ID}/(play|pause|next|previous|seek|volume|play-mode"
                 r"|crossfade|sleep-timer)", False, frozenset()),
        ("POST", rf"/speakers/{ID}/(volume|mute|ungroup|eq)", False, frozenset()),
        ("PUT", "/groups", False, frozenset()),
        # api/queue.py
        ("GET", rf"/groups/{ID}/queue", False, PAGE),
        ("POST", rf"/groups/{ID}/queue", False, frozenset()),
        ("DELETE", rf"/groups/{ID}/queue", False, frozenset()),
        ("DELETE", rf"/groups/{ID}/queue/{POS}", False, frozenset()),
        ("POST", rf"/groups/{ID}/queue/move", False, frozenset()),
        ("POST", rf"/groups/{ID}/queue/{POS}/play", False, frozenset()),
        ("POST", rf"/groups/{ID}/queue/resume", False, frozenset()),
        ("POST", rf"/groups/{ID}/queue/clear-played", False, frozenset()),
        ("POST", rf"/groups/{ID}/radio", False, frozenset()),
        # api/music.py
        ("GET", "/music/search", False, frozenset({"q", "kinds", "limit"})),
        ("GET", rf"/music/albums/{ID}/{ID}", False, frozenset()),
        ("GET", "/music/services", False, frozenset()),
        ("POST", rf"/music/services/{ID}/link", True, frozenset()),
        ("POST", rf"/music/services/{ID}/link/complete", True, frozenset()),
        # api/library.py
        ("GET", "/library/favorites", False, frozenset()),
        ("GET", "/library/playlists", False, frozenset()),
        ("POST", "/library/playlists", False, frozenset()),
        ("GET", rf"/library/playlists/{ID}/items", False, PAGE),
        ("POST", rf"/library/playlists/{ID}/items", False, frozenset()),
        # api/scenes.py
        ("GET", "/scenes", False, frozenset()),
        ("POST", "/scenes", True, frozenset()),
        ("PUT", rf"/scenes/{ID}", True, frozenset()),
        ("DELETE", rf"/scenes/{ID}", True, frozenset()),
        ("POST", rf"/scenes/{ID}/play", False, frozenset()),
        # api/automations.py, api/settings.py (0.6): editing is admin, like scenes
        ("GET", "/automations", False, frozenset()),
        ("GET", "/automations/catalog", False, frozenset()),
        ("POST", "/automations", True, frozenset()),
        ("GET", rf"/automations/{ID}", False, frozenset()),
        ("PUT", rf"/automations/{ID}", True, frozenset()),
        ("DELETE", rf"/automations/{ID}", True, frozenset()),
        ("PUT", rf"/automations/{ID}/enabled", False, frozenset()),
        ("POST", rf"/automations/{ID}/run", False, frozenset()),
        ("GET", rf"/automations/{ID}/runs", False, frozenset()),
        ("POST", rf"/automations/{ID}/duplicate", True, frozenset()),
        ("POST", rf"/automations/{ID}/test", False, frozenset()),
        ("POST", "/automations/test", True, frozenset()),
        ("GET", "/settings", False, frozenset()),
        ("GET", "/settings/timezones", False, frozenset()),
        ("PUT", "/settings/location", True, frozenset()),
        ("PUT", "/settings/country", True, frozenset()),
        ("PUT", "/settings/away", False, frozenset()),
        # api/history.py (M5b): reading is for anyone; clearing and the switch are admin
        ("GET", "/history/recent", False, frozenset({"limit", "speaker_id"})),
        ("GET", "/suggestions", False, frozenset({"limit", "speaker_id"})),
        ("GET", "/media", False, frozenset({"sections", "limit", "speaker_id"})),
        ("DELETE", "/history", True, frozenset()),
        ("PUT", "/settings/history", True, frozenset()),
        ("PUT", "/settings/tidy-queue", True, frozenset()),
        ("PUT", "/settings/public-url", True, frozenset()),
        # api/home_settings.py: pinned lists; changing them is admin, like the Home layout
        ("GET", "/settings/home/pins", False, frozenset()),
        ("PUT", rf"/settings/home/pins/{ID}", True, frozenset()),
        ("POST", rf"/settings/home/pins/{ID}/items", True, frozenset()),
        ("DELETE", rf"/settings/home/pins/{ID}/items", True, frozenset({"ref"})),
        # api/music_v2.py (music providers, 0.5)
        ("GET", "/search", False, frozenset({"q", "kinds", "providers", "limit"})),
        ("GET", "/search/more", False, frozenset({"provider", "kind", "q", "cursor", "limit"})),
        ("GET", "/music/providers", False, frozenset()),
        # api/services.py: adding and removing a music service is admin, like linking
        ("GET", "/music/catalog", False, frozenset()),
        ("POST", rf"/music/catalog/{POS}", True, frozenset()),
        ("DELETE", rf"/music/catalog/{POS}", True, frozenset()),
        ("GET", "/music/home", False, frozenset()),
        ("GET", rf"/music/items/{REF}", False, frozenset()),
        ("GET", rf"/music/items/{REF}/children", False, CURSOR),
        ("GET", rf"/music/items/{REF}/links", False, frozenset()),
        ("GET", rf"/music/artists/{REF}", False, frozenset()),
        ("GET", rf"/music/{ID}/library/{ID}", False, CURSOR),
        ("POST", rf"/groups/{ID}/queue/items", False, frozenset()),
        ("POST", rf"/music/{ID}/playlists", False, frozenset()),
        ("POST", rf"/music/playlists/{REF}/items", False, frozenset()),
        ("DELETE", rf"/music/playlists/{REF}/items", False, frozenset()),
        ("PUT", rf"/music/playlists/{REF}/order", False, frozenset()),
        ("PATCH", rf"/music/playlists/{REF}", False, frozenset()),
        ("DELETE", rf"/music/playlists/{REF}", True, frozenset()),
        ("PUT", rf"/music/library/{REF}", False, frozenset()),
        ("DELETE", rf"/music/library/{REF}", False, frozenset()),
        ("POST", rf"/music/accounts/{ID}/(connect|complete)", True, frozenset()),
        ("DELETE", rf"/music/accounts/{ID}", True, frozenset({"which"})),
        # api/party.py (M6.4): start, change, end and a new code are admin; moderating is
        # not (decision 157). Pairing, /party/join and /guest/* are never exposed here.
        ("GET", "/party", False, frozenset()),
        ("PUT", "/party", True, frozenset()),
        ("DELETE", "/party", True, frozenset()),
        ("POST", "/party/code", True, frozenset()),
        ("POST", rf"/party/requests/{POS}/(approve|reject)", False, frozenset()),
        ("DELETE", rf"/party/requests/{POS}", False, frozenset()),
        ("PUT", rf"/party/guests/{POS}", False, frozenset()),
    ]
]

# Routes whose ref segment may carry an encoded slash.
REF_ROUTES = re.compile(r"/music/(items|playlists|library)/.*")

# One or more non-empty segments of unreserved/sub-delim characters or %XX escapes.
SAFE_PATH = re.compile(r"(/([A-Za-z0-9._~!$&'()*+,;=:@-]|%[0-9A-Fa-f]{2})+)+")
# Escapes that could change the route once decoded: dots, slashes, backslashes, controls.
BAD_ESCAPE = re.compile(r"%(2e|2f|5c|[01][0-9a-f]|7f)", re.IGNORECASE)
BAD_ESCAPE_IN_REF = re.compile(r"%(2e|5c|[01][0-9a-f]|7f)", re.IGNORECASE)
ENCODED_SLASH = re.compile(r"/|%2f", re.IGNORECASE)
SAFE_QUERY = re.compile(r"([A-Za-z0-9._~!'()*=&+-]|%[0-9A-Fa-f]{2})*")
CONTROL = re.compile(r"[\x00-\x1f\x7f]")


def _safe_path(path: str, ref_route: bool) -> bool:
    bad = BAD_ESCAPE_IN_REF if ref_route else BAD_ESCAPE
    if not SAFE_PATH.fullmatch(path) or bad.search(path):
        return False
    # Split on encoded slashes too, so a ref can't smuggle in a dot segment.
    segments = ENCODED_SLASH.split(path)
    return all(segment not in (".", "..") for segment in segments) and ".." not in path


def _query_ok(query: str, keys: frozenset[str]) -> bool:
    if not keys or not SAFE_QUERY.fullmatch(query):
        return False
    try:
        pairs = parse_qsl(query, keep_blank_values=True, strict_parsing=bool(query))
    except ValueError:
        return False
    names = [name for name, _ in pairs]
    return len(names) == len(set(names)) and set(names) <= keys


def allowed(method: str, path: str, is_admin: bool) -> bool:
    """True when `method path` (as the card sends it, `/api/v1/...?query`) may be forwarded."""
    if CONTROL.search(path):
        return False
    route, has_query, query = path.partition("?")
    if not route.startswith(API + "/"):
        return False
    rest = route[len(API):]
    if not _safe_path(route, bool(REF_ROUTES.fullmatch(rest))):
        return False
    for row_method, pattern, admin_only, keys in ROUTES:
        if row_method == method and pattern.fullmatch(rest):
            if has_query and not _query_ok(query, keys):
                return False
            return is_admin or not admin_only
    return False
