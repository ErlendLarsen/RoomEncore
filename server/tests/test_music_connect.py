"""Connecting and disconnecting music accounts (spec §7.7)."""
import json

import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.errors import InvalidRequest, ProviderNotConnected
from roomencore.music.providers.fake import FakeProvider
from roomencore.music.ref_registry import Registry

from .conftest import AUTH, TOKEN

WS = f"/api/v1/ws?token={TOKEN}"
SECRET = "s3cret-paste-value"


class KeyedFake(FakeProvider):
    """Connected while the account store holds a key for it."""

    def __init__(self, accounts) -> None:
        super().__init__("fake")
        self.accounts = accounts

    def status(self):
        return "connected" if self.accounts.get(self.id).get("key") else "not_connected"

    async def connect(self, body):
        if body.get("key") != "good":
            raise InvalidRequest("Fake didn't accept that key")
        self.accounts.set(self.id, {"key": "good-" + SECRET})
        return {"step": "done"}

    async def disconnect(self, which=None):
        self.accounts.delete(self.id)


def make(tmp_path, fake, music):
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN), fake, music,
                     build={"fake": KeyedFake})
    return TestClient(app, headers=AUTH)


def statuses(c) -> dict:
    return {p["id"]: p["status"] for p in c.get("/api/v1/music/providers").json()}


def test_unconnected_provider_is_listed_but_refuses_calls(tmp_path, fake, music):
    with make(tmp_path, fake, music) as c:
        assert statuses(c) == {"fake": "not_connected"}
        r = c.get("/api/v1/music/items/fake:album:a1")
        assert r.status_code == 409 and r.json()["error"] == "provider_not_connected"
        groups = c.get("/api/v1/search", params={"q": "x"}).json()["groups"]
        assert groups == []


def test_connect_lists_connected_and_pushes(tmp_path, fake, music):
    with make(tmp_path, fake, music) as c, c.websocket_connect(WS) as ws:
        ws.receive_json()
        r = c.post("/api/v1/music/accounts/fake/connect", json={"key": "good"})
        assert r.status_code == 200 and r.json() == {"step": "done"}
        assert ws.receive_json() == {"type": "music_accounts_changed"}
        assert statuses(c) == {"fake": "connected"}
        assert c.get("/api/v1/music/items/fake:album:a1").status_code == 200


def test_rejected_paste_never_echoes_the_value(tmp_path, fake, music):
    with make(tmp_path, fake, music) as c:
        r = c.post("/api/v1/music/accounts/fake/connect", json={"key": SECRET})
        assert r.status_code == 400 and SECRET not in r.text
        r = c.post("/api/v1/music/accounts/fake/connect", content=json.dumps([SECRET]),
                   headers={"content-type": "application/json"})
        assert r.status_code == 400 and SECRET not in r.text
        assert statuses(c) == {"fake": "not_connected"}


def test_unknown_provider_is_404(tmp_path, fake, music):
    with make(tmp_path, fake, music) as c:
        assert c.post("/api/v1/music/accounts/nope/connect", json={}).status_code == 404


def test_restart_restores_connected_provider(tmp_path, fake, music):
    with make(tmp_path, fake, music) as c:
        c.post("/api/v1/music/accounts/fake/connect", json={"key": "good"})
    with make(tmp_path, fake, music) as c:
        assert statuses(c) == {"fake": "connected"}


def test_disconnect_forgets_secrets(tmp_path, fake, music):
    with make(tmp_path, fake, music) as c:
        c.post("/api/v1/music/accounts/fake/connect", json={"key": "good"})
        with c.websocket_connect(WS) as ws:
            ws.receive_json()
            assert c.delete("/api/v1/music/accounts/fake").status_code == 204
            assert ws.receive_json() == {"type": "music_accounts_changed"}
        assert statuses(c) == {"fake": "not_connected"}
    assert SECRET not in (tmp_path / "music-accounts.json").read_text()


def test_registry_get_refuses_not_connected():
    r = Registry()
    p = FakeProvider()
    p.set_status("not_connected")
    r.add(p)
    with pytest.raises(ProviderNotConnected):
        r.get("fake")
    assert r.providers() == [p]
