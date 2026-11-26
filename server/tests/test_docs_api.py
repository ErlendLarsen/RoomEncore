"""docs/api.md has one `### METHOD /path` section per route, and none for routes that are gone."""
import re
from pathlib import Path

from roomencore.openapi_export import openapi_dict

API_MD = Path(__file__).parents[2] / "docs" / "api.md"
HEADING = re.compile(r"^### ([A-Z]+) (/\S+)\s*$", re.MULTILINE)

# Path prefixes that a later section of api.md documents. Task 3 deletes this.
NOT_YET = ("/api/v1/music", "/api/v1/library", "/api/v1/media", "/api/v1/scenes",
           "/api/v1/automations", "/api/v1/history", "/api/v1/settings", "/api/v1/art")


def _later(path: str) -> bool:
    return any(path == x or path.startswith(x + "/") for x in NOT_YET)


def documented_routes() -> set[str]:
    return {f"{m} {p}" for m, p in HEADING.findall(API_MD.read_text())}


def app_routes(tmp_path: Path) -> set[str]:
    return {f"{method.upper()} {path}"
            for path, item in openapi_dict(tmp_path)["paths"].items()
            for method in item if method.upper() not in ("HEAD", "OPTIONS")}


def test_every_route_has_a_section(tmp_path):
    missing = {r for r in app_routes(tmp_path) - documented_routes()
               if not _later(r.split(" ", 1)[1])}
    assert not missing, f"routes missing from docs/api.md: {sorted(missing)}"


def test_no_stale_route_sections(tmp_path):
    stale = documented_routes() - app_routes(tmp_path)
    assert not stale, f"docs/api.md documents routes that do not exist: {sorted(stale)}"
