"""The queue a speaker is actually playing.

Sonos apps can attach a private queue (Q:16 and so on) instead of the main Q:0,
and SoCo's queue helpers only read Q:0. These follow the transport's CurrentURI.
Writes go through Sonos's Queue service, which takes a queue id: AVTransport's
queue actions only write Q:0 and fail (800) on a private queue.
"""

import re
from typing import Any

from soco.data_structures_entry import from_didl_string
from soco.exceptions import SoCoException
from soco.services import Queue

_ATTACHED = re.compile(r"^x-rincon-queue:[^#]+#(\d+)$")


def current_uri(spk: Any) -> str:
    return spk.avTransport.GetMediaInfo([("InstanceID", 0)]).get("CurrentURI") or ""


def note_queue(spk: Any, uri: str) -> None:
    """Remember the attached queue (possibly an app's private one) while something else plays."""
    if uri.startswith("x-rincon-queue:"):
        spk.waiting_queue = uri


def _queue_id(uri: str) -> int:
    match = _ATTACHED.match(uri)
    return int(match.group(1)) if match else 0


def _queue_uri(spk: Any) -> str:
    """The attached queue's uri, or the one waiting behind something else; "" for none. A
    waiting queue its app has deleted (empty, or an error) is forgotten."""
    uri = current_uri(spk)
    if uri.startswith("x-rincon-queue:"):
        return uri
    waiting = getattr(spk, "waiting_queue", "")
    if waiting:
        try:
            alive = queue_total(spk, _queue_id(waiting)) > 0
        except SoCoException:
            alive = False
        if not alive:
            waiting = spk.waiting_queue = ""
    return waiting


def active_queue_id(spk: Any) -> int:
    return _queue_id(_queue_uri(spk))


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


def queue_uris(spk: Any, queue_id: int) -> list[str]:
    uris: list[str] = []
    while True:
        items, total = browse_queue(spk, queue_id, len(uris), 500)
        uris += [i.resources[0].uri if getattr(i, "resources", None) else "" for i in items]
        if not items or len(uris) >= total:
            return uris


def first_added(before: list[str], after: list[str]) -> int | None:
    """0-based place of the first new row, or None if the queue did not grow by a block."""
    pairs = enumerate(zip(before, after, strict=False))
    place = next((i for i, (b, a) in pairs if b != a), len(before))
    return place if len(after) > len(before) else None


def queue_total(spk: Any, queue_id: int) -> int:
    return browse_queue(spk, queue_id, 0, 1)[1]


def _queue(spk: Any) -> Any:
    if not hasattr(spk, "queue_service"):
        spk.queue_service = Queue(spk)
    return spk.queue_service


def add_to_active_queue(spk: Any, uri: str, metadata: str, position: int,
                        timeout: float | None = None) -> int:
    """Insert at 1-based `position` (0 appends). Returns the first new track's number."""
    response = _queue(spk).AddURI([
        ("QueueID", active_queue_id(spk)), ("UpdateID", 0), ("EnqueuedURI", uri),
        ("EnqueuedURIMetaData", metadata), ("DesiredFirstTrackNumberEnqueued", position),
        ("EnqueueAsNext", 0)], timeout=timeout)
    return int(response["FirstTrackNumberEnqueued"])


def clear_active_queue(spk: Any) -> None:
    _queue(spk).RemoveAllTracks([("QueueID", active_queue_id(spk)), ("UpdateID", 0)])


def remove_from_active_queue(spk: Any, position: int) -> None:
    _queue(spk).RemoveTrackRange([
        ("QueueID", active_queue_id(spk)), ("UpdateID", 0), ("StartingIndex", position + 1),
        ("NumberOfTracks", 1)])


def remove_range_from_active_queue(spk: Any, start: int, end: int) -> None:
    """Remove the tracks from 0-based `start` up to (not including) `end`."""
    queue_id = active_queue_id(spk)
    count = min(end, queue_total(spk, queue_id)) - start
    if count > 0:
        _queue(spk).RemoveTrackRange([
            ("QueueID", queue_id), ("UpdateID", 0), ("StartingIndex", start + 1),
            ("NumberOfTracks", count)])


def play_from_active_queue(spk: Any, position: int) -> None:
    """Jump to a track. SoCo's play_from_queue always re-attaches Q:0, which drops (and
    deletes) an app's private queue, so only do that when no queue is playing."""
    if not current_uri(spk).startswith("x-rincon-queue:"):
        spk.avTransport.SetAVTransportURI([
            ("InstanceID", 0), ("CurrentURI", _queue_uri(spk) or f"x-rincon-queue:{spk.uid}#0"),
            ("CurrentURIMetaData", "")])
    spk.avTransport.Seek([("InstanceID", 0), ("Unit", "TRACK_NR"), ("Target", position + 1)])
    spk.avTransport.Play([("InstanceID", 0), ("Speed", 1)])


def reorder_active_queue(spk: Any, start: int, insert_before: int) -> None:
    """Move one track (0-based). Callers validate against the active queue's length;
    SoCo's reorder_queue checks Q:0's length instead, which is 0 under a private queue."""
    if insert_before in (start, start + 1):
        return
    _queue(spk).ReorderTracks([
        ("QueueID", active_queue_id(spk)), ("StartingIndex", start + 1), ("NumberOfTracks", 1),
        ("InsertBefore", insert_before + 1), ("UpdateID", 0)])
