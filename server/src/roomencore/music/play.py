"""Play any ref into a group, optionally in the context of its album or playlist."""
from __future__ import annotations

from collections.abc import Awaitable, Callable
from urllib.parse import urlsplit, urlunsplit

from roomencore.errors import InvalidRequest
from roomencore.music.model import parse_ref
from roomencore.music.ref_registry import Registry
from roomencore.sonos.backend import EnqueueMode, SonosBackend
from roomencore.state import StateStore

Run = Callable[[], Awaitable[None]]  # may carry `.detail`: what it plays, for the failure log


def safe_uri(uri: str) -> str:
    """For logs: speaker ids as they are; a web address loses its query and sign-in."""
    scheme, sep, rest = uri.partition("://")
    if not sep:
        return uri
    wrapper = ""
    if "://" in rest:  # aac://https://...
        wrapper, (scheme, _, rest) = scheme + "://", rest.partition("://")
    parts = urlsplit(f"{scheme}://{rest}")
    host = parts.netloc.rpartition("@")[2]
    return wrapper + urlunsplit((parts.scheme, host, parts.path, "", ""))


async def play_ref(backend: SonosBackend, store: StateStore, registry: Registry,
                   group_id: str, ref: str, mode: EnqueueMode,
                   context: str | None = None, start: int | None = None) -> Run:
    """Resolve the ref now (so bad refs fail synchronously) and return the speaker work.

    With a context, play_now and replace queue the whole container and jump to `start`;
    next and end ignore the context and queue only the ref. Stations always play now."""
    parse_ref(ref)
    if start is not None and context is None:
        raise InvalidRequest("start needs a context")
    in_context = context is not None and mode in ("play_now", "replace")
    if in_context:
        parse_ref(context)
    target = await registry.for_ref(context if in_context else ref).sonos_target(
        context if in_context else ref)
    if target.how == "set_uri":
        mode = "play_now"

    async def run() -> None:
        await backend.enqueue(group_id, target.uri, target.metadata, mode)
        if mode in ("play_now", "replace"):
            store.source_started(group_id, context if in_context else ref, target.uri)
        if not in_context or (mode == "play_now" and not start):
            return  # play_now already started the container's first track
        group = store.snapshot().groups.get(group_id)
        first = (group.queue_position or 0) if group and mode == "play_now" else 0
        await backend.queue_play(group_id, first + (start or 0))

    within = f" context={context}" if in_context else ""
    run.detail = f"ref={ref}{within} mode={mode} uri={safe_uri(target.uri)}"
    return run
