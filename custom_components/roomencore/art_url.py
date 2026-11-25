"""The card-facing cover URL for a server `art_url`, shared by the art view and the actions."""

from __future__ import annotations

from urllib.parse import urlencode

ART_PATH = "/api/roomencore/art"


def cover_url(art_url: str | None, art_key: str) -> str | None:
    """`https:` art loads directly; `http:` (speaker) art goes through the art view.

    Only the entry's art key goes in the URL, never the server token or an HA token.
    """
    if not art_url or art_url.startswith("https:"):
        return art_url or None
    return f"{ART_PATH}?" + urlencode({"u": art_url, "key": art_key})
