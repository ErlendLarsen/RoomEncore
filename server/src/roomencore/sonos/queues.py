"""The queue a speaker is actually playing.

Sonos apps can attach a private queue (Q:16 and so on) instead of the main Q:0,
and SoCo's queue helpers only read Q:0. These follow the transport's CurrentURI.
"""

import re
from typing import Any

from soco.data_structures_entry import from_didl_string

_ATTACHED = re.compile(r"^x-rincon-queue:[^#]+#(\d+)$")


def active_queue_id(spk: Any) -> int:
    uri = spk.avTransport.GetMediaInfo([("InstanceID", 0)]).get("CurrentURI") or ""
    match = _ATTACHED.match(uri)
    return int(match.group(1)) if match else 0


def browse_queue(spk: Any, queue_id: int, start: int, count: int) -> tuple[list[Any], int]:
    response = spk.contentDirectory.Browse([
        ("ObjectID", f"Q:{queue_id}"), ("BrowseFlag", "BrowseDirectChildren"), ("Filter", "*"),
        ("StartingIndex", start), ("RequestedCount", count), ("SortCriteria", "")])
    items = from_didl_string(response["Result"]) if response.get("Result") else []
    for item in items:
        art = getattr(item, "album_art_uri", None)
        if art and not art.startswith(("http://", "https://")):
            item.album_art_uri = f"http://{spk.ip_address}:1400{art}"
    return items, int(response.get("TotalMatches", len(items)))


def queue_total(spk: Any, queue_id: int) -> int:
    return browse_queue(spk, queue_id, 0, 1)[1]


def remove_from_active_queue(spk: Any, position: int) -> None:
    spk.avTransport.RemoveTrackFromQueue([
        ("InstanceID", 0), ("ObjectID", f"Q:{active_queue_id(spk)}/{position + 1}"),
        ("UpdateID", "0")])
