"""group and ungroup."""
from __future__ import annotations

from roomencore.automations.registry import Field, TypeSpec
from roomencore.errors import InvalidRequest


async def group(ctx, cfg: dict) -> None:
    rooms = ctx.present([cfg["coordinator"], *cfg["members"]])
    if cfg["coordinator"] not in rooms:
        raise InvalidRequest("the coordinator room is not available")
    await ctx.backend.regroup(rooms[0], rooms[1:])


async def ungroup(ctx, cfg: dict) -> None:
    groups = [g for g in ctx.store.snapshot().groups.values() if len(g.member_ids) > 1]
    # "All" unjoins members only: a coordinator that leaves hands its music to another room.
    targets = cfg.get("rooms") or [m for g in groups for m in g.member_ids
                                   if m != g.coordinator_id]
    saved = [(g.coordinator_id, list(g.member_ids)) for g in groups
             if any(m in targets for m in g.member_ids)]
    if saved:
        ctx.engine.saved_grouping = saved
    for r in ctx.present(targets):
        await ctx.backend.ungroup(r)


async def restore_grouping(ctx, cfg: dict) -> None:
    saved = ctx.engine.saved_grouping
    for i, (coord, members) in enumerate(saved):
        rooms = ctx.present([coord, *(m for m in members if m != coord)])
        if len(rooms) >= 2:
            try:
                await ctx.backend.regroup(rooms[0], rooms[1:])
            except Exception:
                if ctx.engine.saved_grouping is saved:
                    ctx.engine.saved_grouping = saved[i:]
                raise
    if ctx.engine.saved_grouping is saved:
        ctx.engine.saved_grouping = []


SPECS = (
    (TypeSpec("group", "Group rooms", [
        Field("coordinator", "room", label="Main room"),
        Field("members", "rooms", label="Join")]), group),
    (TypeSpec("ungroup", "Ungroup rooms", [
        Field("rooms", "rooms", required=False, label="Rooms (empty = all)")]), ungroup),
    (TypeSpec("restore_grouping", "Restore grouping", []), restore_grouping),
)
