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


def play_from_active_queue(spk: Any, position: int) -> None:
    """Jump to a track. SoCo's play_from_queue always re-attaches Q:0, which drops (and
    deletes) an app's private queue, so only do that when no queue is playing."""
    uri = spk.avTransport.GetMediaInfo([("InstanceID", 0)]).get("CurrentURI") or ""
    if not uri.startswith("x-rincon-queue:"):
        spk.avTransport.SetAVTransportURI([
            ("InstanceID", 0), ("CurrentURI", f"x-rincon-queue:{spk.uid}#0"),
            ("CurrentURIMetaData", "")])
    spk.avTransport.Seek([("InstanceID", 0), ("Unit", "TRACK_NR"), ("Target", position + 1)])
    spk.avTransport.Play([("InstanceID", 0), ("Speed", 1)])


def reorder_active_queue(spk: Any, start: int, insert_before: int) -> None:
    """Move one track (0-based). Callers validate against the active queue's length;
    SoCo's reorder_queue checks Q:0's length instead, which is 0 under a private queue."""
    if insert_before in (start, start + 1):
        return
    spk.avTransport.ReorderTracksInQueue([
        ("InstanceID", 0), ("StartingIndex", start + 1), ("NumberOfTracks", 1),
        ("InsertBefore", insert_before + 1), ("UpdateID", 0)])
