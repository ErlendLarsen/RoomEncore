"""Safe playlist editing (spec §7.7, §7.8): stale lists are refused, never guessed."""
import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.errors import NotEditable, NotSupported, PlaylistChanged
from roomencore.music.playlist_edits import PlaylistEditor
from roomencore.music.providers.fake import FakeProvider
from roomencore.music.ref_registry import Registry
from roomencore.state import MusicEvent, StateStore

from .conftest import AUTH, TOKEN

P1 = "fake:playlist:p1"
P2 = "fake:playlist:p2"
WS = f"/api/v1/ws?token={TOKEN}"


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def prov():
    return FakeProvider("fake", page_size=2)


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def store():
    return StateStore()


@pytest.fixture
def editor(prov, clock, store):
    r = Registry()
    r.add(prov)
    return PlaylistEditor(r, store, clock=clock)


def order(prov) -> list[str]:
    return [e for e, _ in prov.playlists["p1"]["entries"]]


async def test_entries_reads_every_page(editor):
    assert await editor.entries(P1) == ["e1", "e2", "e3", "e4"]


async def test_reorder_reaches_provider_and_emits(editor, prov, store):
    seen = []
    store._emit = seen.append  # type: ignore[method-assign]
    await editor.reorder(P1, ["e4", "e1", "e2", "e3"])
    assert order(prov) == ["e4", "e1", "e2", "e3"]
    assert seen == [MusicEvent({"type": "playlist_changed", "ref": P1})]


async def test_reorder_on_stale_list_is_refused(editor, prov, clock):
    await editor.entries(P1)
    prov.playlists["p1"]["entries"].pop(1)  # e2 removed elsewhere
    clock.now += 11
    with pytest.raises(PlaylistChanged):
        await editor.reorder(P1, ["e4", "e1", "e2", "e3"])
    assert prov.calls["reorder_playlist"] == 0


async def test_reorder_that_drops_an_entry_is_refused(editor, prov):
    with pytest.raises(PlaylistChanged):
        await editor.reorder(P1, ["e1", "e2", "e3"])
    assert order(prov) == ["e1", "e2", "e3", "e4"]
    assert prov.calls["reorder_playlist"] == 0


async def test_remove_unknown_entry_is_refused(editor, prov):
    with pytest.raises(PlaylistChanged):
        await editor.remove(P1, ["e9"])
    assert prov.calls["remove_from_playlist"] == 0


async def test_remove_of_an_ambiguous_entry_id_is_refused(editor, prov):
    prov.playlists["p1"]["entries"].append(("e2", "t2"))  # Apple: one id for both copies
    with pytest.raises(PlaylistChanged):
        await editor.remove(P1, ["e2"])
    assert prov.calls["remove_from_playlist"] == 0


async def test_remove_then_entries_trusts_the_write(editor, prov):
    await editor.remove(P1, ["e2"])
    assert order(prov) == ["e1", "e3", "e4"]
    reads = prov.calls["children"]
    assert await editor.entries(P1) == ["e1", "e3", "e4"]
    assert prov.calls["children"] == reads


async def test_remove_then_reorder_with_fresh_positional_ids_works(editor, prov):
    prov.positional_entries = True  # Spotify/Sonos: ids encode position + version
    await editor.remove(P1, ["e2"])
    prov.playlists["p1"]["entries"] = [("f1", "t1"), ("f3", "t3"), ("f4", "t4")]
    await editor.reorder(P1, ["f4", "f1", "f3"])
    assert order(prov) == ["f4", "f1", "f3"]


async def test_add_survives_sync_lag_until_trust_expires(editor, prov, clock):
    before = list(prov.playlists["p1"]["entries"])
    await editor.add(P1, ["fake:track:t6"])
    prov.playlists["p1"]["entries"] = before  # the service still serves the old list
    assert await editor.entries(P1) == ["e1", "e2", "e3", "e4", "e5"]
    clock.now += 10.5
    assert await editor.entries(P1) == ["e1", "e2", "e3", "e4"]


async def test_add_reports_duplicates_and_still_adds(editor, prov):
    out = await editor.add(P1, ["fake:track:t2", "fake:track:t6"])
    assert out == {"duplicates": ["fake:track:t2"]}
    assert [t for _, t in prov.playlists["p1"]["entries"]] == ["t1", "t2", "t3", "t4", "t2", "t6"]


async def test_station_is_refused_and_nothing_is_added(editor, prov):
    with pytest.raises(NotSupported):
        await editor.add(P1, ["fake:track:t6", "fake:station:s1"])
    assert prov.calls["add_to_playlist"] == 0
    assert order(prov) == ["e1", "e2", "e3", "e4"]


async def test_non_editable_playlist_is_refused(editor, prov):
    with pytest.raises(NotEditable):
        await editor.reorder(P2, ["e1"])
    with pytest.raises(NotEditable):
        await editor.add(P2, ["fake:track:t1"])
    assert prov.calls["children"] == 0


# routes

@pytest.fixture
def v2(tmp_path, fake, music, prov):
    r = Registry()
    r.add(prov)
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN), fake, music, registry=r)
    with TestClient(app) as c:
        c.headers.update(AUTH)
        yield c


def test_reorder_route_pushes_playlist_changed(v2, prov):
    with v2.websocket_connect(WS) as ws:
        ws.receive_json()
        r = v2.put(f"/api/v1/music/playlists/{P1}/order",
                   json={"entries": ["e4", "e1", "e2", "e3"]})
        assert r.status_code == 204
        assert ws.receive_json() == {"type": "playlist_changed", "ref": P1}
    assert order(prov) == ["e4", "e1", "e2", "e3"]


def test_stale_reorder_route_is_409(v2):
    r = v2.put(f"/api/v1/music/playlists/{P1}/order", json={"entries": ["e1", "e2", "e3"]})
    assert r.status_code == 409 and r.json()["error"] == "playlist_changed"


def test_remove_route(v2, prov):
    r = v2.request("DELETE", f"/api/v1/music/playlists/{P1}/items", json={"entries": ["e9"]})
    assert r.status_code == 409
    r = v2.request("DELETE", f"/api/v1/music/playlists/{P1}/items", json={"entries": ["e1"]})
    assert r.status_code == 204 and order(prov) == ["e2", "e3", "e4"]


def test_add_route_returns_duplicates(v2):
    r = v2.post(f"/api/v1/music/playlists/{P1}/items",
                json={"refs": ["fake:track:t1"], "position": 0})
    assert r.status_code == 200 and r.json() == {"duplicates": ["fake:track:t1"]}


def test_non_editable_route_is_403(v2):
    r = v2.put(f"/api/v1/music/playlists/{P2}/order", json={"entries": ["e1"]})
    assert r.status_code == 403 and r.json()["error"] == "not_editable"


def test_create_rename_delete_routes(v2, prov):
    r = v2.post("/api/v1/music/fake/playlists", json={"name": "New"})
    assert r.status_code == 201 and r.json()["title"] == "New"
    ref = r.json()["ref"]
    assert v2.patch(f"/api/v1/music/playlists/{ref}", json={"name": "Renamed"}).status_code == 204
    assert v2.get(f"/api/v1/music/items/{ref}").json()["title"] == "Renamed"
    assert v2.delete(f"/api/v1/music/playlists/{ref}").status_code == 204
    assert v2.get(f"/api/v1/music/items/{ref}").status_code == 404


def test_save_and_unsave_routes(v2, prov):
    assert v2.put("/api/v1/music/library/fake:album:a1").status_code == 204
    assert prov.saved == {"fake:album:a1"}
    assert v2.delete("/api/v1/music/library/fake:album:a1").status_code == 204
    assert prov.saved == set()


def test_save_without_capability_is_400(tmp_path, fake, music):
    r = Registry()
    r.add(FakeProvider("fake", caps=set()))
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN), fake, music, registry=r)
    with TestClient(app) as c:
        c.headers.update(AUTH)
        assert c.put("/api/v1/music/library/fake:album:a1").status_code == 400
        assert c.put(f"/api/v1/music/playlists/{P1}/order",
                     json={"entries": ["e1"]}).status_code == 400
