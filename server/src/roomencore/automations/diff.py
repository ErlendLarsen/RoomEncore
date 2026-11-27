"""Helpers for comparing two household states."""
from __future__ import annotations

from roomencore.model import Group, HouseholdState


def group_of(state: HouseholdState, speaker_id: str) -> Group | None:
    """The group a speaker belongs to, or None if the speaker is unknown."""
    for g in state.groups.values():
        if speaker_id in g.member_ids:
            return g
    return None


def is_playing(group: Group | None) -> bool:
    return group is not None and group.playback == "playing"


def track_uri(group: Group | None) -> str | None:
    return group.track.uri if group is not None and group.track is not None else None
