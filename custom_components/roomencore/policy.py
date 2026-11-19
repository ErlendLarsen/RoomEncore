"""Which server routes the card may reach through HA, and who may use them.

One explicit table, not a prefix. The path is checked as sent and forwarded unchanged,
so what is matched is what the server gets. Anything not listed is denied.
"""

from __future__ import annotations

import re
from urllib.parse import parse_qsl

API = "/api/v1"
ID = r"[^/]+"
POS = r"\d+"
PAGE = frozenset({"offset", "limit"})

# (method, path after /api/v1 as an anchored regex, admin only, allowed query keys)
ROUTES: list[tuple[str, re.Pattern[str], bool, frozenset[str]]] = [
    (method, re.compile(path), admin, query)  # always used with fullmatch
    for method, path, admin, query in [
        ("GET", "/state", False, frozenset()),
        ("POST", rf"/groups/{ID}/(play|pause|next|previous|seek|volume|play-mode)", False,
         frozenset()),
        ("POST", rf"/rooms/{ID}/(volume|mute|ungroup)", False, frozenset()),
        ("PUT", "/groups", False, frozenset()),
        # api/queue.py
        ("GET", rf"/groups/{ID}/queue", False, PAGE),
        ("POST", rf"/groups/{ID}/queue", False, frozenset()),
        ("DELETE", rf"/groups/{ID}/queue", False, frozenset()),
        ("DELETE", rf"/groups/{ID}/queue/{POS}", False, frozenset()),
        ("POST", rf"/groups/{ID}/queue/move", False, frozenset()),
        ("POST", rf"/groups/{ID}/queue/{POS}/play", False, frozenset()),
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
    ]
]

# One or more non-empty segments of unreserved/sub-delim characters or %XX escapes.
SAFE_PATH = re.compile(r"(/([A-Za-z0-9._~!$&'()*+,;=:@-]|%[0-9A-Fa-f]{2})+)+")
# Escapes that could change the route once decoded: dots, slashes, backslashes, controls.
BAD_ESCAPE = re.compile(r"%(2e|2f|5c|[01][0-9a-f]|7f)", re.IGNORECASE)
SAFE_QUERY = re.compile(r"([A-Za-z0-9._~!'()*=&+-]|%[0-9A-Fa-f]{2})*")
CONTROL = re.compile(r"[\x00-\x1f\x7f]")


def _safe_path(path: str) -> bool:
    if not SAFE_PATH.fullmatch(path) or BAD_ESCAPE.search(path):
        return False
    return all(segment not in (".", "..") for segment in path.split("/")) and ".." not in path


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
    if not route.startswith(API + "/") or not _safe_path(route):
        return False
    rest = route[len(API):]
    for row_method, pattern, admin_only, keys in ROUTES:
        if row_method == method and pattern.fullmatch(rest):
            if has_query and not _query_ok(query, keys):
                return False
            return is_admin or not admin_only
    return False
