"""The queue position to resume from, remembered while a station or episode plays outside it
(the speaker loses it). Kept in a small file so a restart does not forget it, and shifted when
rows before it are removed or moved."""
from __future__ import annotations

import json
import logging
from collections.abc import MutableMapping
from dataclasses import replace
from pathlib import Path

from roomencore.model import Group

log = logging.getLogger(__name__)


class ResumeMemory(dict[str, int]):
    """Group id -> queue position (0-based); written to `path` on every change."""

    def __init__(self, path: Path | None = None) -> None:
        super().__init__()
        self._path = path
        if path is not None and path.exists():
            try:
                saved = json.loads(path.read_text())
                self.update({k: v for k, v in saved.items()
                             if isinstance(k, str) and isinstance(v, int)})
            except (OSError, ValueError, AttributeError):
                log.warning("resume positions file is unreadable; starting empty")

    def _save(self) -> None:
        if self._path is None:
            return
        try:
            self._path.parent.mkdir(parents=True, exist_ok=True)
            self._path.write_text(json.dumps(self))
        except OSError:
            log.debug("could not save resume positions", exc_info=True)

    def __setitem__(self, group_id: str, position: int) -> None:
        if self.get(group_id) != position:
            super().__setitem__(group_id, position)
            self._save()

    def pop(self, group_id, *default):  # type: ignore[override]
        found = group_id in self
        value = super().pop(group_id, *default)
        if found:
            self._save()
        return value

    def removed(self, group_id: str, start: int, end: int) -> None:
        """Rows start..end-1 left the queue."""
        at = self.get(group_id)
        if at is None or at < start:
            return
        self[group_id] = at - (end - start) if at >= end else start

    def moved(self, group_id: str, from_position: int, to_position: int) -> None:
        """The row at from_position now sits at to_position."""
        at = self.get(group_id)
        if at is None:
            return
        if at == from_position:
            self[group_id] = to_position
        elif from_position < at <= to_position:
            self[group_id] = at - 1
        elif to_position <= at < from_position:
            self[group_id] = at + 1


def remember(memory: MutableMapping[str, int], group: Group, outside: bool) -> Group:
    """Note the position of a group playing its queue; outside it, offer the noted one."""
    if outside:
        return replace(group, queue_position=None, resume_position=memory.get(group.id))
    if group.queue_position is not None:
        memory[group.id] = group.queue_position
    return group
