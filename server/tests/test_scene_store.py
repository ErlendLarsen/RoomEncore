import pytest

from roomencore.db import open_db
from roomencore.errors import InvalidRequest, NotFound
from roomencore.model import MediaItem
from roomencore.scenes.model import SceneDraft, SceneSpeaker
from roomencore.scenes.store import SceneStore


def source(kind="favorite"):
    return MediaItem(
        id="fav1", title="Jazz", subtitle="mix", art_url=None, kind=kind,
        service="sonos", uri="x-rincon:1", metadata="<DIDL/>", queueable=True,
    )


def draft(name="Dinner", **kw):
    base = dict(
        name=name,
        speakers=(SceneSpeaker("RINCON_A", 30), SceneSpeaker("RINCON_B", 40)),
        coordinator_speaker_id="RINCON_A",
        source=source(),
        shuffle=True,
        repeat="all",
    )
    base.update(kw)
    return SceneDraft(**base)


@pytest.fixture
def store(tmp_path):
    return SceneStore(open_db(tmp_path / "roomencore.db"))


def test_create_assigns_slug_id(store):
    assert store.create(draft("Dinner time")).id == "dinner-time"


def test_same_name_gets_suffix(store):
    assert store.create(draft("Dinner")).id == "dinner"
    assert store.create(draft("Dinner")).id == "dinner-2"


def test_empty_slug_falls_back(store):
    assert store.create(draft("!!!")).id == "scene"


def test_rename_keeps_id(store):
    s = store.create(draft("Dinner"))
    u = store.update(s.id, draft("Supper"))
    assert (u.id, u.name) == ("dinner", "Supper")
    assert store.get("dinner").name == "Supper"


def test_round_trip_survives_reopen(tmp_path):
    path = tmp_path / "roomencore.db"
    conn = open_db(path)
    created = SceneStore(conn).create(draft())
    conn.close()
    again = SceneStore(open_db(path))
    assert again.get("dinner") == created
    assert again.get("dinner").source == source()
    assert [s.id for s in again.list()] == ["dinner"]


def test_none_source(store):
    assert store.create(draft(source=None)).source is None


def test_delete(store):
    store.create(draft())
    store.delete("dinner")
    assert store.list() == []
    with pytest.raises(NotFound):
        store.delete("dinner")


@pytest.mark.parametrize(
    "kw",
    [
        dict(speakers=()),
        dict(speakers=(SceneSpeaker("RINCON_A", 101),), coordinator_speaker_id="RINCON_A"),
        dict(speakers=(SceneSpeaker("RINCON_A", -1),), coordinator_speaker_id="RINCON_A"),
        dict(coordinator_speaker_id="RINCON_Z"),
        dict(source=source("track")),
        dict(name="  "),
    ],
)
def test_validation(store, kw):
    with pytest.raises(InvalidRequest):
        store.create(draft(**kw))
    with pytest.raises(InvalidRequest):
        store.update(store.create(draft("ok")).id, draft(**kw))


@pytest.mark.parametrize("kind", ["favorite", "playlist", "station"])
def test_accepted_source_kinds(store, kind):
    assert store.create(draft(source=source(kind))).source.kind == kind


def test_from_dict():
    d = SceneDraft.from_dict(
        {
            "name": "X",
            "speakers": [{"speaker_id": "A", "volume": 5}],
            "coordinator_speaker_id": "A",
            "source": None,
        }
    )
    assert d.speakers == (SceneSpeaker("A", 5),) and d.repeat == "off" and d.shuffle is False


def test_get_missing_raises_not_found(store):
    with pytest.raises(NotFound):
        store.get("nope")


def test_duplicate_speaker_ids_rejected(store):
    speakers = (SceneSpeaker("RINCON_A", 30), SceneSpeaker("RINCON_A", 40))
    with pytest.raises(InvalidRequest):
        store.create(draft(speakers=speakers))


def test_extras_round_trip(store):
    speakers = (SceneSpeaker("RINCON_A", 30, bass=3, treble=-2, loudness=False),
             SceneSpeaker("RINCON_B", 40))
    created = store.create(draft(speakers=speakers, crossfade=True, sleep_timer_min=45))
    got = store.get(created.id)
    assert got.speakers == speakers
    assert got.crossfade is True and got.sleep_timer_min == 45


def test_old_scene_json_loads_with_none_extras(store):
    body = ('{"speakers": [{"speaker_id": "A", "volume": 5}], "coordinator_speaker_id": "A",'
            ' "source": null, "shuffle": false, "repeat": "off"}')
    store._conn.execute("INSERT INTO scenes (id, name, body) VALUES ('old', 'Old', ?)", (body,))
    scene = store.get("old")
    assert scene.crossfade is None and scene.sleep_timer_min is None
    assert scene.speakers[0].bass is None and scene.speakers[0].treble is None
    assert scene.speakers[0].loudness is None


@pytest.mark.parametrize("minutes", [0, 1440, -1])
def test_sleep_timer_range_rejected(store, minutes):
    with pytest.raises(InvalidRequest):
        store.create(draft(sleep_timer_min=minutes))


@pytest.mark.parametrize("field", ["bass", "treble"])
@pytest.mark.parametrize("value", [11, -11])
def test_eq_range_rejected(store, field, value):
    with pytest.raises(InvalidRequest):
        store.create(draft(speakers=(SceneSpeaker("RINCON_A", 30, **{field: value}),)))
