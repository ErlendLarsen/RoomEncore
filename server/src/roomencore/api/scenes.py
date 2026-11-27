"""Scene endpoints: saved speaker groups with volumes and a source.

Handlers are async so every SceneStore call runs on the event loop; the SQLite
connection is shared without a lock.
"""

from __future__ import annotations

import logging
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response
from pydantic import BaseModel

from roomencore.api.deps import get_backend, get_store
from roomencore.errors import RoomEncoreError, error_code
from roomencore.model import MediaItem, MediaKind, Repeat, to_jsonable
from roomencore.scenes.model import Scene, SceneDraft, SceneSpeaker
from roomencore.scenes.player import play_scene
from roomencore.scenes.store import SceneStore
from roomencore.sonos.backend import SonosBackend
from roomencore.state import StateStore

log = logging.getLogger(__name__)
router = APIRouter(prefix="/scenes")
Backend = Annotated[SonosBackend, Depends(get_backend)]
Store = Annotated[StateStore, Depends(get_store)]


def get_scenes(request: Request) -> SceneStore:
    return request.app.state.scenes


Scenes = Annotated[SceneStore, Depends(get_scenes)]


class SceneSpeakerIn(BaseModel):
    speaker_id: str
    volume: int
    bass: int | None = None
    treble: int | None = None
    loudness: bool | None = None


class SourceIn(BaseModel):
    id: str
    title: str
    subtitle: str | None = None
    art_url: str | None = None
    kind: MediaKind
    service: str
    uri: str
    metadata: str | None = None
    queueable: bool = True


class SceneIn(BaseModel):
    name: str
    speakers: list[SceneSpeakerIn]
    coordinator_speaker_id: str
    source: SourceIn | None = None
    shuffle: bool = False
    repeat: Repeat = "off"
    crossfade: bool | None = None
    sleep_timer_min: int | None = None

    def to_draft(self) -> SceneDraft:
        return SceneDraft(
            name=self.name,
            speakers=tuple(SceneSpeaker(r.speaker_id, r.volume, r.bass, r.treble, r.loudness)
                         for r in self.speakers),
            coordinator_speaker_id=self.coordinator_speaker_id,
            source=MediaItem(**self.source.model_dump()) if self.source else None,
            shuffle=self.shuffle,
            repeat=self.repeat,
            crossfade=self.crossfade,
            sleep_timer_min=self.sleep_timer_min,
        )


@router.get("")
async def list_scenes(scenes: Scenes) -> list:
    return to_jsonable(scenes.list())


@router.post("", status_code=201)
async def create_scene(body: SceneIn, scenes: Scenes, store: Store) -> dict:
    scene = scenes.create(body.to_draft())
    store.scenes_changed()
    return to_jsonable(scene)


@router.put("/{scene_id}")
async def update_scene(scene_id: str, body: SceneIn, scenes: Scenes, store: Store) -> dict:
    scene = scenes.update(scene_id, body.to_draft())
    store.scenes_changed()
    return to_jsonable(scene)


@router.delete("/{scene_id}", status_code=204)
async def delete_scene(scene_id: str, scenes: Scenes, store: Store) -> Response:
    scenes.delete(scene_id)
    store.scenes_changed()
    return Response(status_code=204)


async def _run_play(backend: SonosBackend, store: StateStore, scene: Scene) -> None:
    try:
        await play_scene(backend, store, scene)
    except RoomEncoreError as exc:
        log.warning("Scene %s failed: %s", scene.id, exc)
        known = store.snapshot().speakers
        present = [r.speaker_id for r in scene.speakers if r.speaker_id in known]
        group_id = (scene.coordinator_speaker_id if scene.coordinator_speaker_id in present
                    else present[0] if present else scene.coordinator_speaker_id)
        store.enqueue_failed(group_id, error_code(exc)[1], str(exc))


@router.post("/{scene_id}/play", status_code=202)
async def play(scene_id: str, scenes: Scenes, backend: Backend, store: Store,
               tasks: BackgroundTasks) -> dict:
    scene = scenes.get(scene_id)
    tasks.add_task(_run_play, backend, store, scene)
    return {"accepted": True}
