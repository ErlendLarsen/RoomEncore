"""Pinned lists: the Radio section and one section per service, kept by the household."""
import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.music.providers.fake import FakeProvider
from roomencore.music.ref_registry import Registry

from .conftest import AUTH, TOKEN

HOME = "/api/v1/settings/home"
PINS = f"{HOME}/pins"


def station(provider="s1", id_="p3", **over):
    return {"ref": f"{provider}:station:{id_}", "kind": "station", "title": id_.upper(),
            "subtitle": None, "art_url": "https://art/x.png", "playable": True,
            "browsable": False, "provider": provider, **over}


def show(provider="s1", id_="show1"):
    return station(provider, id_, ref=f"{provider}:shelf:{id_}", kind="shelf", playable=False,
                   browsable=True)


@pytest.fixture
def client(tmp_path, fake, music):
    r = Registry()
    for id_, name in (("sonos", "Sonos"), ("s1", "Radio One"), ("s2", "Casts")):
        r.add(FakeProvider(id_, name))
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN), fake, music, registry=r)
    with TestClient(app) as c:
        c.headers.update(AUTH)
        changed = []
        app.state.store.settings_changed = lambda: changed.append(1)
        c.changed = changed
        yield c


def put(client, list_id, *items):
    return client.put(f"{PINS}/{list_id}", json={"items": list(items)})


def home(client):
    return [s for s in client.get("/api/v1/music/home").json()["shelves"]
            if s["section"] == "pins"]


def test_empty(client):
    assert client.get(PINS).json() == {"lists": {"radio": []}}


def test_put_replaces_and_reorders(client):
    a, b = station("s1", "a"), station("s2", "b")
    r = put(client, "radio", {**a, "duration_s": None, "editable": False}, b)
    assert r.status_code == 200
    assert r.json() == {"lists": {"radio": [a, b]}}
    assert client.changed == [1]
    put(client, "radio", b, a)
    assert client.get(PINS).json()["lists"]["radio"] == [b, a]
    put(client, "s1", show())
    put(client, "s1")
    assert client.get(PINS).json()["lists"] == {"radio": [b, a]}


@pytest.mark.parametrize("list_id, items, status", [
    ("radio", [show()], 400),
    ("radio", [station(ref="not-a-ref")], 400),
    ("radio", [station(), station()], 400),
    ("s1", [station("s2")], 400),
    ("s1", [{**station("s1"), "provider": "s2"}], 400),
    ("radio", [station(id_=str(i)) for i in range(51)], 422),
    ("sonos", [], 404),
    ("roomencore", [], 404),
    ("gone", [], 404),
])
def test_put_rejects(client, list_id, items, status):
    assert put(client, list_id, *items).status_code == status
    assert client.get(PINS).json() == {"lists": {"radio": []}}
    assert client.changed == []


def add(client, list_id, item):
    return client.post(f"{PINS}/{list_id}/items", json=item)


def test_add_and_remove_one_keep_the_rest(client):
    a, b = station("s1", "a"), station("s2", "b")
    put(client, "radio", a)
    assert add(client, "radio", b).json() == {"lists": {"radio": [a, b]}}
    assert add(client, "radio", a).json() == {"lists": {"radio": [a, b]}}  # already there
    r = client.delete(f"{PINS}/radio/items", params={"ref": a["ref"]})
    assert r.json() == {"lists": {"radio": [b]}}
    assert client.delete(f"{PINS}/radio/items", params={"ref": a["ref"]}).json() == r.json()
    assert client.changed.count(1) == 3  # put, add, remove; the repeats change nothing


def test_first_add_shows_the_section_in_a_custom_layout(client):
    custom = [{"kind": "recent", "provider": "roomencore"}]
    client.put(HOME, json={"sections": custom})
    add(client, "s1", show())
    assert client.get(HOME).json()["sections"] == custom + [{"kind": "pins", "provider": "s1"}]


def test_add_rejects(client):
    assert add(client, "radio", show()).status_code == 400
    assert add(client, "gone", show()).status_code == 404
    put(client, "radio", *[station(id_=str(i)) for i in range(50)])
    assert add(client, "radio", station(id_="new")).status_code == 400
    assert client.delete(f"{PINS}/gone/items", params={"ref": "x:y:z"}).status_code == 404


def test_fifty_fit(client):
    assert put(client, "radio", *[station(id_=str(i)) for i in range(50)]).status_code == 200


def test_options(client):
    options = client.get(HOME).json()["options"]
    pins = [(o["provider"], o["provider_name"]) for o in options if o["kind"] == "pins"]
    assert pins == [("roomencore", "Radio"), ("s1", "Radio One"), ("s2", "Casts")]


def test_default_layout_shows_non_empty_lists_after_recent(client):
    put(client, "s2", show("s2"))
    put(client, "radio", station())
    sections = client.get(HOME).json()["sections"]
    start = sections.index({"kind": "recent", "provider": "roomencore"}) + 1
    assert sections[start:start + 2] == [{"kind": "pins", "provider": "roomencore"},
                                         {"kind": "pins", "provider": "s2"}]
    assert [(s["title"], s["provider"]) for s in home(client)] == [
        ("Radio", "roomencore"), ("Casts", "s2")]
    assert home(client)[0]["items"][0]["title"] == "P3"
    assert client.get(HOME).json()["custom"] is False


def test_first_pin_appends_section_to_custom_layout(client):
    custom = [{"kind": "recent", "provider": "roomencore"}]
    client.put(HOME, json={"sections": custom})
    put(client, "s1", show())
    put(client, "radio", station())
    added = [{"kind": "pins", "provider": "s1"}, {"kind": "pins", "provider": "roomencore"}]
    assert client.get(HOME).json()["sections"] == custom + added
    client.put(HOME, json={"sections": custom})  # hidden by hand: stays hidden
    put(client, "radio", station(id_="other"))
    assert client.get(HOME).json()["sections"] == custom


def test_removed_service_is_left_out_of_home_but_kept(client):
    a, b = station("s1", "a"), station("s2", "b")
    put(client, "radio", a, b)
    put(client, "s2", show("s2"))
    client.app.state.registry.remove("s2")
    [radio] = home(client)
    assert [i["ref"] for i in radio["items"]] == [a["ref"]]
    assert client.get(PINS).json()["lists"] == {"radio": [a, b], "s2": [show("s2")]}
    assert put(client, "radio", b, a).status_code == 200
    assert put(client, "s2").status_code == 404


def test_signed_out_service_still_shows(client):
    put(client, "s1", show())
    client.app.state.registry.peek("s1").set_status("needs_reconnect")
    assert [s["title"] for s in home(client)] == ["Radio One"]


def test_stored_sections_of_a_removed_service_can_be_saved_again(client):
    gone = {"kind": "pins", "provider": "s1"}
    radio = {"kind": "pins", "provider": "roomencore"}
    assert client.put(HOME, json={"sections": [gone, radio]}).status_code == 200
    client.app.state.registry.remove("s1")
    r = client.put(HOME, json={"sections": [radio, gone]})
    assert r.status_code == 200
    assert r.json()["sections"] == [radio, gone]
    new = {"kind": "recent", "provider": "s1"}
    assert client.put(HOME, json={"sections": [radio, gone, new]}).status_code == 400
