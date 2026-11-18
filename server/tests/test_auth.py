import stat

from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.auth import load_or_create_token
from roomencore.config import Settings


def test_token_created_once_and_reused(tmp_path):
    settings = Settings(data_dir=tmp_path)
    first = load_or_create_token(settings)
    assert len(first) >= 32
    assert load_or_create_token(settings) == first
    assert stat.S_IMODE((tmp_path / "token").stat().st_mode) == 0o600


def test_env_token_overrides_file(tmp_path):
    load_or_create_token(Settings(data_dir=tmp_path))
    assert load_or_create_token(Settings(data_dir=tmp_path, token="fixed")) == "fixed"


def client(tmp_path):
    return TestClient(create_app(Settings(data_dir=tmp_path, token="secret")))


def test_protected_route_401_without_token(tmp_path):
    response = client(tmp_path).get("/api/v1/state")
    assert response.status_code == 401
    assert response.json() == {"error": "unauthorized"}


def test_protected_route_ok_with_token(tmp_path):
    response = client(tmp_path).get("/api/v1/state", headers={"Authorization": "Bearer secret"})
    assert response.status_code == 200


def test_health_still_public(tmp_path):
    assert client(tmp_path).get("/api/v1/health").status_code == 200


def test_empty_token_file_is_regenerated(tmp_path):
    from roomencore.auth import load_or_create_token
    from roomencore.config import Settings
    (tmp_path / "token").write_text("")
    assert load_or_create_token(Settings(data_dir=tmp_path))


def test_empty_given_token_never_matches():
    from roomencore.auth import _matches
    assert _matches("", "") is False
