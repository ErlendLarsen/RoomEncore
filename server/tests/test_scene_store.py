import pytest

from roomencore.db import open_db
from roomencore.errors import InvalidRequest, NotFound
from roomencore.model import MediaItem
from roomencore.scenes.model import SceneDraft, SceneRoom
from roomencore.scenes.store import SceneStore


def source(kind="favorite"):
    return MediaItem(
        id="fav1", title="Jazz", subtitle="mix", art_url=None, kind=kind,
        service="sonos", uri="x-rincon:1", metadata="<DIDL/>", queueable=True,
    )


def draft(name="Dinner", **kw):
    base = dict(
        name=name,
        rooms=(SceneRoom("RINCON_A", 30), SceneRoom("RINCON_B", 40)),
        coordinator_room_id="RINCON_A",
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
        dict(rooms=()),
        dict(rooms=(SceneRoom("RINCON_A", 101),), coordinator_room_id="RINCON_A"),
        dict(rooms=(SceneRoom("RINCON_A", -1),), coordinator_room_id="RINCON_A"),
        dict(coordinator_room_id="RINCON_Z"),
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
            "rooms": [{"room_id": "A", "volume": 5}],
            "coordinator_room_id": "A",
            "source": None,
        }
    )
    assert d.rooms == (SceneRoom("A", 5),) and d.repeat == "off" and d.shuffle is False


def test_get_missing_raises_not_found(store):
    with pytest.raises(NotFound):
        store.get("nope")


def test_duplicate_room_ids_rejected(store):
    rooms = (SceneRoom("RINCON_A", 30), SceneRoom("RINCON_A", 40))
    with pytest.raises(InvalidRequest):
        store.create(draft(rooms=rooms))
