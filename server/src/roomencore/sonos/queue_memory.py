"""The queue position to resume from, remembered while a station or episode plays outside it
(the speaker loses it)."""
from __future__ import annotations

from collections.abc import MutableMapping
from dataclasses import replace

from roomencore.model import Group


def remember(memory: MutableMapping[str, int], group: Group, outside: bool) -> Group:
    """Note the position of a group playing its queue; outside it, offer the noted one."""
    if outside:
        return replace(group, queue_position=None, resume_position=memory.get(group.id))
    if group.queue_position is not None:
        memory[group.id] = group.queue_position
    return group
