import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings

from .conftest import AUTH, TOKEN


@pytest.fixture
def web_client(tmp_path, fake):
    web = tmp_path / "web"
    (web / "assets").mkdir(parents=True)
    (web / "index.html").write_text("<!doctype html><title>RoomEncore</title>")
    (web / "assets" / "a.js").write_text("export {}")
    (web / "manifest.webmanifest").write_text("{}")
    (web / "sw.js").write_text("")
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN, web_dir=web), backend=fake)
    with TestClient(app) as c:
        yield c


def test_root_serves_index(web_client):
    r = web_client.get("/")
    assert r.status_code == 200 and "RoomEncore" in r.text


def test_unknown_app_path_falls_back_to_index(web_client):
    r = web_client.get("/queue")
    assert r.status_code == 200 and "RoomEncore" in r.text


def test_assets_are_served_with_their_type(web_client):
    r = web_client.get("/assets/a.js")
    assert r.status_code == 200 and "javascript" in r.headers["content-type"]


def test_unknown_api_path_is_json_404(web_client):
    r = web_client.get("/api/v1/nope", headers=AUTH)
    assert r.status_code == 404 and r.headers["content-type"].startswith("application/json")


def test_api_still_needs_token(web_client):
    assert web_client.get("/api/v1/state").status_code == 401


def test_no_web_dir_means_no_root(client):
    assert client.get("/").status_code == 404


def test_manifest_has_its_type_and_sw_is_not_cached(web_client):
    m = web_client.get("/manifest.webmanifest")
    assert m.status_code == 200
    assert m.headers["content-type"].startswith("application/manifest+json")
    sw = web_client.get("/sw.js")
    assert sw.headers["cache-control"] == "no-cache"


def test_web_head_root(web_client):
    assert web_client.head("/").status_code == 200


def test_unknown_api_404_shape(web_client):
    r = web_client.get("/api/v1/nope", headers=AUTH)
    assert r.status_code == 404
    assert r.json() == {"error": "not_found", "detail": "/api/v1/nope"}
