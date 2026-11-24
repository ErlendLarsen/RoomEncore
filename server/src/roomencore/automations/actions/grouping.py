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
    for r in ctx.present(cfg["rooms"]):
        await ctx.backend.ungroup(r)


SPECS = (
    (TypeSpec("group", "Group rooms", [
        Field("coordinator", "room", label="Main room"),
        Field("members", "rooms", label="Join")]), group),
    (TypeSpec("ungroup", "Ungroup rooms", [Field("rooms", "rooms", label="Rooms")]), ungroup),
)
