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
