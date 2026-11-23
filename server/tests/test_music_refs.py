"""Now-playing and queue items carry a ref, or a raw ref any Sonos playlist accepts."""
import base64

import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.model import Track
from roomencore.music.providers.fake import FakeProvider
from roomencore.music.ref_registry import Registry
from roomencore.music.refs import annotate_refs

from .conftest import AUTH, TOKEN

Q = "/api/v1/groups/RINCON_A/queue"


def _t(uri):
    return Track(uri, None, None, None, 1, uri, None)


def _raw(uri):
    return "sonos:raw:" + base64.urlsafe_b64encode(uri.encode()).decode()


@pytest.fixture
def rclient(tmp_path, fake, music):
    registry = Registry()
    registry.add(FakeProvider())
    fake.external_queue_edit("RINCON_A", [_t("x-fake:t1"), _t("x-other:zz")])
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN), backend=fake, music=music,
                     registry=registry)
    with TestClient(app, headers=AUTH) as c:
        c.post(f"{Q}/0/play")
        yield c


def test_annotate_maps_and_falls_back_to_raw():
    out = annotate_refs({"a": {"uri": "x-fake:t1"}, "b": [{"uri": "y"}], "c": {"uri": None}},
                        lambda u: "fake:track:t1" if u == "x-fake:t1" else None)
    assert out["a"]["ref"] == "fake:track:t1" and "raw_ref" not in out["a"]
    assert out["b"][0] == {"uri": "y", "raw_ref": _raw("y")}
    assert out["c"] == {"uri": None}


def test_state_track_has_ref(rclient):
    track = rclient.get("/api/v1/state").json()["groups"]["RINCON_A"]["track"]
    assert track["ref"] == "fake:track:t1"


def test_queue_items_annotated(rclient):
    items = rclient.get(Q).json()["items"]
    assert items[0]["track"]["ref"] == "fake:track:t1"
    assert items[1]["track"]["raw_ref"] == _raw("x-other:zz")
    assert "ref" not in items[1]["track"]


def test_ws_state_annotated(rclient):
    with rclient.websocket_connect(f"/api/v1/ws?token={TOKEN}") as ws:
        state = ws.receive_json()["state"]
    assert state["groups"]["RINCON_A"]["track"]["ref"] == "fake:track:t1"
