"""docs/api.md has one `### METHOD /path` section per route, and none for routes that are gone."""
import re
from pathlib import Path

from roomencore.openapi_export import openapi_dict

API_MD = Path(__file__).parents[2] / "docs" / "api.md"
HEADING = re.compile(r"^### ([A-Z]+) (/\S+)\s*$", re.MULTILINE)

WS_TYPES = frozenset({
    "state", "queue_changed", "error", "scenes_changed", "settings_changed", "automation_ran",
    "automations_changed", "playlist_changed", "music_accounts_changed", "notice",
    "source_changed", "track_changed", "pong", "party_changed"})
SRC = Path(__file__).parents[1] / "src" / "roomencore"
WS_SOURCES = [SRC / "api" / "ws.py", SRC / "music" / "connect.py", SRC / "music" / "wiring.py",
              SRC / "music" / "playlist_edits.py", SRC / "automations" / "music_events.py"]


def documented_routes() -> set[str]:
    return {f"{m} {p}" for m, p in HEADING.findall(API_MD.read_text())}


def app_routes(tmp_path: Path) -> set[str]:
    return {f"{method.upper()} {path}"
            for path, item in openapi_dict(tmp_path)["paths"].items()
            for method in item if method.upper() not in ("HEAD", "OPTIONS")}


def test_every_route_has_a_section(tmp_path):
    missing = app_routes(tmp_path) - documented_routes()
    assert not missing, f"routes missing from docs/api.md: {sorted(missing)}"


def test_no_stale_route_sections(tmp_path):
    stale = documented_routes() - app_routes(tmp_path)
    assert not stale, f"docs/api.md documents routes that do not exist: {sorted(stale)}"


def test_ws_types_have_sections():
    text = API_MD.read_text()
    assert "\n## Websocket" in text, "docs/api.md has no '## Websocket' section"
    ws = text.split("\n## Websocket", 1)[1]
    headings = set(re.findall(r"^### (\S+)\s*$", ws, re.MULTILINE))
    headings.discard("Connecting")
    assert headings == WS_TYPES, f"ws sections differ from WS_TYPES: {sorted(headings ^ WS_TYPES)}"


def test_ws_literals_are_listed():
    literals = {t for f in WS_SOURCES for t in re.findall(r'"type": "([a-z_]+)"', f.read_text())}
    unknown = literals - WS_TYPES
    assert not unknown, f"websocket types missing from WS_TYPES: {sorted(unknown)}"
