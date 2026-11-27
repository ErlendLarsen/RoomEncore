"""source_changed / track_changed payloads from two household states."""
from __future__ import annotations

from roomencore.automations.diff import track_uri
from roomencore.automations.sources import kind_of
from roomencore.model import HouseholdState


def music_events(prev: HouseholdState, cur: HouseholdState) -> list[dict]:
    out: list[dict] = []
    for g in cur.groups.values():
        old = prev.groups.get(g.id)
        uri, old_uri = track_uri(g), track_uri(old)
        speakers = list(g.member_ids)
        kind, old_kind = kind_of(uri), kind_of(old_uri)
        if kind is not None and kind != old_kind:
            out.append({"type": "source_changed", "group_id": g.id, "speaker_ids": speakers,
                        "kind": kind, "prev": old_kind})
        if uri is not None and uri != old_uri:
            t = g.track
            out.append({"type": "track_changed", "group_id": g.id, "speaker_ids": speakers,
                        "title": t.title, "artist": t.artist, "album": t.album})
    return out
