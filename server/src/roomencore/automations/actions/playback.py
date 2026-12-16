"""play_scene, play_source and pause."""
from __future__ import annotations

from roomencore.automations.diff import group_of, is_playing
from roomencore.automations.registry import Field, TypeSpec
from roomencore.errors import InvalidRequest
from roomencore.model import MediaItem
from roomencore.scenes.player import play_scene as _play_scene


async def play_scene(ctx, cfg: dict) -> None:
    await _play_scene(ctx.backend, ctx.store, ctx.scenes.get(cfg["scene_id"]))


def _item(src: dict) -> MediaItem:
    return MediaItem(id=src.get("id") or src["uri"], title=src.get("title") or "",
                     subtitle=src.get("subtitle"), art_url=src.get("art_url"),
                     kind=src.get("kind") or "track", service=src.get("service") or "",
                     uri=src["uri"], metadata=src.get("metadata"),
                     queueable=src.get("queueable", True))


async def play_source(ctx, cfg: dict) -> None:
    speakers = ctx.present(cfg["speakers"])
    if not speakers:
        raise InvalidRequest("none of the speakers are available")
    item = _item(cfg["source"])
    gid = await ctx.backend.regroup(speakers[0], speakers[1:])
    if item.queueable and not await ctx.backend.is_episode(item.uri):
        await ctx.backend.queue_clear(gid)
    await ctx.backend.enqueue(gid, item.uri, item.metadata, "play_now")
    ctx.store.source_started(gid, item.id, item.uri, item.title, item.art_url)


async def pause(ctx, cfg: dict) -> None:
    state = ctx.store.snapshot()
    speakers = cfg.get("speakers") or []
    if speakers:
        groups = {g.id: g for r in ctx.present(speakers) if (g := group_of(state, r))}
    else:
        groups = state.groups
    for gid, g in groups.items():
        if is_playing(g):
            await ctx.backend.pause(gid)


SPECS = (
    (TypeSpec("play_scene", "Play a scene", [Field("scene_id", "scene", label="Scene")]),
     play_scene),
    (TypeSpec("play_source", "Play something", [
        Field("speakers", "speakers", label="Speakers"), Field("source", "source", label="What")]),
     play_source),
    (TypeSpec("pause", "Pause", [Field("speakers", "speakers", required=False,
                                       label="Speakers (empty = all)")]), pause),
)
