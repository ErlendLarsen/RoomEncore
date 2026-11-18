from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings


def test_health_returns_ok_and_version(tmp_path):
    client = TestClient(create_app(Settings(data_dir=tmp_path)))
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "version": "0.2.2"}
