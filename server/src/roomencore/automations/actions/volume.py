"""set_volume (absolute or relative, with optional fade) and mute."""
from __future__ import annotations

from roomencore.automations.registry import Field, TypeSpec
from roomencore.errors import InvalidRequest


def _clamp(v: float) -> int:
    return max(0, min(100, round(v)))


async def set_volume(ctx, cfg: dict) -> None:
    rooms = ctx.present(cfg["rooms"])
    known = ctx.store.snapshot().rooms
    start = {r: known[r].volume for r in rooms}
    if cfg.get("volume") is not None:
        target = {r: _clamp(cfg["volume"]) for r in rooms}
    else:
        target = {r: _clamp(start[r] + cfg["delta"]) for r in rooms}
    steps = int(cfg.get("fade_s") or 0)
    for i in range(1, steps):
        for r in rooms:
            level = start[r] + (target[r] - start[r]) * i / steps
            await ctx.backend.set_room_volume(r, _clamp(level))
        await ctx.sleep(1)
    for r in rooms:
        await ctx.backend.set_room_volume(r, target[r])


def _one_of(cfg: dict) -> None:
    if (cfg.get("volume") is None) == (cfg.get("delta") is None):
        raise InvalidRequest("set_volume needs exactly one of volume or delta")


async def mute(ctx, cfg: dict) -> None:
    for r in ctx.present(cfg["rooms"]):
        await ctx.backend.set_room_mute(r, cfg["muted"])


SPECS = (
    (TypeSpec("set_volume", "Set volume", [
        Field("rooms", "rooms", label="Rooms"),
        Field("volume", "number", required=False, min=0, max=100, label="Volume"),
        Field("delta", "number", required=False, min=-100, max=100, label="Change by"),
        Field("fade_s", "number", required=False, min=0, max=600, label="Fade (seconds)"),
    ], extra_check=_one_of), set_volume),
    (TypeSpec("mute", "Mute or unmute", [
        Field("rooms", "rooms", label="Rooms"), Field("muted", "bool", label="Muted")]), mute),
)
