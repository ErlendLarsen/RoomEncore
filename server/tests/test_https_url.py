import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.https_url import https_address

from .certs import make_cert


@pytest.mark.parametrize("public, names, port, expected", [
    ("https://a.example.com", ("a.example.com",), 8584, "https://a.example.com"),
    ("https://a.example.com:9000", ("*.example.com",), 8584, "https://a.example.com:9000"),
    ("https://other.test", ("music.example.com",), 8584, "https://music.example.com:8584"),
    ("http://a.example.com", ("music.example.com",), 8584, "https://music.example.com:8584"),
    (None, ("*.example.com", "music.example.com"), None, "https://music.example.com"),
    (None, ("*.example.com",), 8584, None),
    (None, (), 8584, None),
])
def test_https_address(public, names, port, expected):
    assert https_address(public, names, port) == expected


def test_health_without_certificate(tmp_path):
    client = TestClient(create_app(Settings(data_dir=tmp_path)))
    assert client.get("/api/v1/health").json()["https_url"] is None


def test_health_with_certificate(tmp_path):
    cert, key = make_cert(tmp_path)
    client = TestClient(create_app(Settings(data_dir=tmp_path, certfile=cert, keyfile=key)))
    response = client.get("/api/v1/health", headers={"Host": "192.168.1.5:8584"})
    assert response.json()["https_url"] == "https://music.example.com:8584"


def _health_url(app):
    return TestClient(app).get("/api/v1/health",
                               headers={"Host": "192.168.1.5:8584"}).json()["https_url"]


def test_health_takes_names_from_the_loaded_certificate(tmp_path):
    cert, key = make_cert(tmp_path)
    app = create_app(Settings(data_dir=tmp_path, certfile=cert, keyfile=key))
    cert.write_text("half-written renewal")
    assert _health_url(app) == "https://music.example.com:8584"


@pytest.mark.parametrize("public, expected", [
    ("https://music.example.com:9443", "https://music.example.com:9443"),
    ("https://other.example.com", "https://music.example.com:8584"),
])
def test_health_uses_public_address_only_when_covered(tmp_path, public, expected):
    cert, key = make_cert(tmp_path)
    app = create_app(Settings(data_dir=tmp_path, certfile=cert, keyfile=key))
    app.state.settings_store.set_public_url(public)
    assert _health_url(app) == expected
