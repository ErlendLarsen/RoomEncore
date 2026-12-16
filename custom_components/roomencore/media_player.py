"""One media player per speaker. A speaker's transport controls its group, as in the Sonos app."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from homeassistant.components.media_player import (
    MediaPlayerEnqueue,
    MediaPlayerEntity,
    MediaPlayerEntityFeature,
    MediaPlayerState,
    MediaType,
    RepeatMode,
)
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.util import slugify

from . import RoomEncoreConfigEntry, RoomEncoreData
from .client import API, CannotConnect
from .const import DOMAIN

PARALLEL_UPDATES = 0

PLAYBACK = {"playing": MediaPlayerState.PLAYING, "paused": MediaPlayerState.PAUSED,
            "stopped": MediaPlayerState.IDLE, "transitioning": MediaPlayerState.BUFFERING}
ENQUEUE = {MediaPlayerEnqueue.PLAY: "play_now", MediaPlayerEnqueue.NEXT: "next",
           MediaPlayerEnqueue.ADD: "end", MediaPlayerEnqueue.REPLACE: "replace"}
FEATURES = (
    MediaPlayerEntityFeature.PLAY | MediaPlayerEntityFeature.PAUSE
    | MediaPlayerEntityFeature.STOP | MediaPlayerEntityFeature.NEXT_TRACK
    | MediaPlayerEntityFeature.PREVIOUS_TRACK | MediaPlayerEntityFeature.SEEK
    | MediaPlayerEntityFeature.VOLUME_SET | MediaPlayerEntityFeature.VOLUME_STEP
    | MediaPlayerEntityFeature.VOLUME_MUTE | MediaPlayerEntityFeature.SHUFFLE_SET
    | MediaPlayerEntityFeature.REPEAT_SET | MediaPlayerEntityFeature.GROUPING
    | MediaPlayerEntityFeature.PLAY_MEDIA | MediaPlayerEntityFeature.MEDIA_ENQUEUE
)


async def async_setup_entry(hass: HomeAssistant, entry: RoomEncoreConfigEntry,
                            async_add_entities: AddConfigEntryEntitiesCallback) -> None:
    data = entry.runtime_data
    known: set[str] = set()
    players: dict[str, SpeakerPlayer] = {}  # the ones added to HA, for group_members refresh

    @callback
    def add_new_speakers(_message: dict | None = None) -> None:
        new = [rid for rid in data.state.get("speakers", {}) if rid not in known]
        known.update(new)
        if new:
            async_add_entities(SpeakerPlayer(data, rid, players) for rid in new)

    add_new_speakers()
    data.listeners.add(add_new_speakers)
    entry.async_on_unload(lambda: data.listeners.discard(add_new_speakers))


class SpeakerPlayer(MediaPlayerEntity):
    _attr_has_entity_name = True
    _attr_name = None  # the device (the speaker) names the entity
    _attr_should_poll = False
    _attr_media_content_type = MediaType.MUSIC

    def __init__(self, data: RoomEncoreData, speaker_id: str,
                 players: dict[str, SpeakerPlayer]) -> None:
        self._data = data
        self._speaker_id = speaker_id
        self._players = players
        name = self._speaker["name"]
        self._attr_unique_id = speaker_id
        self.entity_id = f"media_player.{DOMAIN}_{slugify(name)}"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, speaker_id)}, name=name, manufacturer="Sonos",
            model=self._speaker.get("model"))

    # ---- state ---------------------------------------------------------------------
    @property
    def _speaker(self) -> dict[str, Any]:
        return self._data.state.get("speakers", {}).get(self._speaker_id) or {}

    @property
    def _group(self) -> dict[str, Any]:
        return self._data.state.get("groups", {}).get(self._speaker.get("group_id")) or {}

    @property
    def _track(self) -> dict[str, Any]:
        return self._group.get("track") or {}

    @property
    def _station(self) -> str | None:
        return self._track.get("source") if self._track.get("kind") == "radio" else None

    @property
    def supported_features(self) -> MediaPlayerEntityFeature:
        # A station or episode outside the queue has nothing to skip to.
        outside = self._track.get("kind") or self._group.get("resume_position") is not None
        if outside and self._group.get("queue_position") is None:
            return FEATURES & ~(MediaPlayerEntityFeature.NEXT_TRACK
                                | MediaPlayerEntityFeature.PREVIOUS_TRACK)
        return FEATURES

    @property
    def available(self) -> bool:
        return self._data.connected and bool(self._speaker.get("available")) and bool(self._group)

    @property
    def state(self) -> MediaPlayerState | None:
        return PLAYBACK.get(self._group.get("playback"), MediaPlayerState.IDLE)

    @property
    def volume_level(self) -> float | None:
        volume = self._speaker.get("volume")
        return None if volume is None else volume / 100

    @property
    def is_volume_muted(self) -> bool | None:
        return self._speaker.get("muted")

    @property
    def media_title(self) -> str | None:
        return self._station or self._track.get("title")

    @property
    def media_artist(self) -> str | None:
        artist = self._track.get("artist")
        if self._station:  # the stream's song goes under the station name
            return " – ".join(p for p in (artist, self._track.get("title")) if p) or None
        if self._track.get("kind") == "podcast":
            return self._track.get("source") or artist
        return artist

    @property
    def media_album_name(self) -> str | None:
        return None if self._track.get("kind") else self._track.get("album")

    @property
    def media_duration(self) -> int | None:
        return self._track.get("duration_s")

    @property
    def media_position(self) -> int | None:
        return self._group.get("position_s") if self._track else None

    @property
    def media_position_updated_at(self) -> datetime | None:
        at = self._group.get("position_at")
        return datetime.fromtimestamp(at, UTC) if at and self._track else None

    @property
    def media_image_url(self) -> str | None:
        return self._track.get("art_url")

    @property
    def shuffle(self) -> bool | None:
        return self._group.get("shuffle")

    @property
    def repeat(self) -> RepeatMode | None:
        repeat = self._group.get("repeat")
        return RepeatMode(repeat) if repeat in ("off", "all", "one") else None

    @property
    def group_members(self) -> list[str] | None:
        registry = er.async_get(self.hass)
        ids = (registry.async_get_entity_id("media_player", DOMAIN, rid)
               for rid in self._group.get("member_ids", []))
        return [entity_id for entity_id in ids if entity_id]

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        group, speaker = self._group, self._speaker
        seconds, at = group.get("sleep_timer_s"), group.get("sleep_timer_at")
        end = datetime.fromtimestamp(at + seconds, UTC).isoformat() if seconds and at else None
        fmt = group.get("audio_format")  # badges only; None when the format is unknown
        return {"sleep_timer_end": end, "crossfade": group.get("crossfade"),
                "bass": speaker.get("bass"), "treble": speaker.get("treble"),
                "loudness": speaker.get("loudness"),
                "audio_format": list(fmt.get("badges") or []) if fmt else None}

    async def async_get_media_image(self) -> tuple[bytes | None, str | None]:
        url = self.media_image_url
        if url and url.startswith("http:"):  # a speaker: only the server can reach it
            art = await self._data.client.art(url)
            return art if art else (None, None)
        return await super().async_get_media_image()

    async def async_added_to_hass(self) -> None:
        self._data.listeners.add(self._on_message)
        self._players[self._speaker_id] = self

        @callback
        def removed() -> None:
            self._data.listeners.discard(self._on_message)
            self._players.pop(self._speaker_id, None)

        self.async_on_remove(removed)
        # Speakers already shown may list this one in group_members now that it has an id.
        for player in self._players.values():
            if player is not self and self._speaker_id in player._group.get("member_ids", []):
                player.async_write_ha_state()

    @callback
    def _on_message(self, message: dict) -> None:
        if message.get("type") in ("state", "status"):
            self.async_write_ha_state()

    # ---- commands ------------------------------------------------------------------
    async def _send(self, method: str, path: str, body: Any = None) -> None:
        try:
            status, reply = await self._data.client.request(method, API + path, body)
        except CannotConnect as exc:
            raise HomeAssistantError("RoomEncore server is unreachable") from exc
        if status >= 300:
            error = reply.get("error") if isinstance(reply, dict) else None
            raise HomeAssistantError(f"RoomEncore server refused ({status} {error or ''})")

    async def _group_post(self, action: str, body: Any = None) -> None:
        if not (group_id := self._speaker.get("group_id")):
            raise HomeAssistantError("This speaker is not on the RoomEncore server right now")
        await self._send("POST", f"/groups/{group_id}/{action}", body)

    async def async_media_play(self) -> None:
        await self._group_post("play")

    async def async_media_pause(self) -> None:
        await self._group_post("pause")

    async def async_media_stop(self) -> None:
        await self._group_post("pause")

    async def async_media_next_track(self) -> None:
        await self._group_post("next")

    async def async_media_previous_track(self) -> None:
        await self._group_post("previous")

    async def async_media_seek(self, position: float) -> None:
        await self._group_post("seek", {"position_s": int(position)})

    async def async_set_shuffle(self, shuffle: bool) -> None:
        await self._group_post("play-mode", {"shuffle": shuffle})

    async def async_set_repeat(self, repeat: RepeatMode) -> None:
        await self._group_post("play-mode", {"repeat": RepeatMode(repeat).value})

    async def async_set_volume_level(self, volume: float) -> None:
        await self._send("POST", f"/speakers/{self._speaker_id}/volume",
                         {"volume": round(volume * 100)})

    async def async_mute_volume(self, mute: bool) -> None:
        await self._send("POST", f"/speakers/{self._speaker_id}/mute", {"muted": mute})

    async def async_join_players(self, group_members: list[str]) -> None:
        """This speaker leads; its current group stays together unless it was only a member."""
        registry = er.async_get(self.hass)
        joining = []
        for entity_id in group_members:
            entry = registry.async_get(entity_id)
            if entry is None or entry.platform != DOMAIN:
                raise HomeAssistantError(f"{entity_id} is not a RoomEncore speaker")
            joining.append(entry.unique_id)
        group = self._group
        current = (list(group.get("member_ids", [self._speaker_id]))
                   if group.get("coordinator_id") == self._speaker_id else [self._speaker_id])
        members = list(dict.fromkeys([*current, *joining]))
        await self._send("PUT", "/groups",
                         {"coordinator_id": self._speaker_id, "member_ids": members})

    async def async_unjoin_player(self) -> None:
        await self._send("POST", f"/speakers/{self._speaker_id}/ungroup")

    async def async_play_media(self, media_type: MediaType | str, media_id: str,
                               **kwargs: Any) -> None:
        """`media_id` is the item's URI; its DIDL goes in `extra.metadata`."""
        enqueue = kwargs.get("enqueue") or MediaPlayerEnqueue.PLAY
        extra = kwargs.get("extra") or {}
        await self._group_post("queue", {"uri": media_id, "metadata": extra.get("metadata"),
                                         "mode": ENQUEUE[MediaPlayerEnqueue(enqueue)]})
