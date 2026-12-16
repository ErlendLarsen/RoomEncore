from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings


def test_health_returns_ok_and_version(tmp_path):
    client = TestClient(create_app(Settings(data_dir=tmp_path)))
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "version": "0.25.1", "https_url": None}


def test_health_head(tmp_path):
    client = TestClient(create_app(Settings(data_dir=tmp_path)))
    assert client.head("/api/v1/health").status_code == 200


def test_unknown_api_404_shape_without_web(tmp_path):
    from .conftest import AUTH, TOKEN
    client = TestClient(create_app(Settings(data_dir=tmp_path, token=TOKEN)))
    r = client.get("/api/v1/nope", headers=AUTH)
    assert r.status_code == 404
    assert r.json() == {"error": "not_found", "detail": "/api/v1/nope"}


def test_startup_survives_prune_failure(tmp_path, monkeypatch):
    from roomencore.history.store import HistoryStore

    def boom(self, now):
        raise RuntimeError("disk")
    monkeypatch.setattr(HistoryStore, "prune", boom)
    with TestClient(create_app(Settings(data_dir=tmp_path))) as client:
        assert client.get("/api/v1/health").status_code == 200
