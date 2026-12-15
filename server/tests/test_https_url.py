import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.config import Settings
from roomencore.https_url import cert_name, https_url

from .certs import make_cert


def test_cert_name_skips_wildcards(tmp_path):
    cert, _ = make_cert(tmp_path, "DNS:*.example.com,DNS:music.example.com")
    assert cert_name(cert) == "music.example.com"


@pytest.mark.parametrize("san", ["DNS:*.example.com", None])
def test_cert_name_without_usable_name(tmp_path, san):
    cert, _ = make_cert(tmp_path, san)
    assert cert_name(cert) is None


def test_cert_name_of_unreadable_file(tmp_path):
    bad = tmp_path / "cert.pem"
    bad.write_text("not a certificate")
    assert cert_name(bad) is None
    assert cert_name(tmp_path / "missing.pem") is None


def test_https_url(tmp_path):
    cert, _ = make_cert(tmp_path)
    public = "https://a.example.com"
    assert https_url(public, None, 8584) is None
    assert https_url(public, cert, 8584) == public
    assert https_url("http://a.example.com", cert, 8584) == "https://music.example.com:8584"
    assert https_url(None, cert, None) == "https://music.example.com"


def test_health_without_certificate(tmp_path):
    client = TestClient(create_app(Settings(data_dir=tmp_path)))
    assert client.get("/api/v1/health").json()["https_url"] is None


def test_health_with_certificate(tmp_path):
    cert, key = make_cert(tmp_path)
    client = TestClient(create_app(Settings(data_dir=tmp_path, certfile=cert, keyfile=key)))
    response = client.get("/api/v1/health", headers={"Host": "192.168.1.5:8584"})
    assert response.json()["https_url"] == "https://music.example.com:8584"
