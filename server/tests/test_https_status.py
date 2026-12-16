import socket
import threading

import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.certificate import CertInfo, Tls
from roomencore.config import Settings
from roomencore.https_status import https_status

from .certs import make_cert
from .conftest import AUTH, TOKEN

LAN = "192.168.1.5"
URL = "/api/v1/settings/https"


def _tls(tmp_path, san="DNS:roomencore.example.com", **settings):
    if not settings and san:
        cert, key = make_cert(tmp_path, san)
        settings = {"certfile": cert, "keyfile": key}
    return Tls(Settings(data_dir=tmp_path, **settings))


def _status(tls, public_url=None, port=8584, resolve=lambda _: [LAN], lan=lambda: LAN,
            server_port=8584, **kw):
    return https_status(tls, public_url, port, server_port, resolve=resolve, lan=lan, **kw)


def test_off(tmp_path):
    assert _status(_tls(tmp_path, san=None), "http://192.168.1.5:8584") == {
        "state": "off", "problem": None, "names": [], "expires": None,
        "address": None, "public_url_covered": None, "port_mismatch": False, "dns": None}


def test_external(tmp_path):
    url = "https://roomencore.example.com"
    assert _status(_tls(tmp_path, san=None), url) == {
        "state": "external", "problem": None, "names": [], "expires": None,
        "address": url, "public_url_covered": None, "port_mismatch": False, "dns": None}


def test_on(tmp_path):
    tls = _tls(tmp_path)
    status = _status(tls)
    assert status.pop("expires").endswith("Z")
    assert status == {
        "state": "on", "problem": None, "names": ["roomencore.example.com"],
        "address": "https://roomencore.example.com:8584", "public_url_covered": None,
        "port_mismatch": False,
        "dns": {"name": "roomencore.example.com", "addresses": [LAN], "points_here": True}}


def test_expires_is_iso_utc(tmp_path):
    tls = _tls(tmp_path)
    tls.info = CertInfo(("roomencore.example.com",), 0.0)
    assert _status(tls, port=None)["expires"] == "1970-01-01T00:00:00Z"
    assert _status(tls, port=None)["address"] == "https://roomencore.example.com"


def test_error_keeps_what_startup_found(tmp_path):
    cert, key = make_cert(tmp_path, "DNS:roomencore.example.com")
    good = key.read_bytes()
    key.unlink()
    tls = _tls(tmp_path, certfile=cert, keyfile=key)
    key.write_bytes(good)  # fixed on disk, but only a restart turns HTTPS on
    status = _status(tls)
    assert (status["state"], status["problem"]) == ("error", "key_missing")
    assert status["names"] == ["roomencore.example.com"]


def test_error_without_readable_certificate(tmp_path):
    tls = _tls(tmp_path, certfile=tmp_path / "nope.pem", keyfile=tmp_path / "nokey.pem")
    status = _status(tls, "https://roomencore.example.com")
    assert (status["state"], status["problem"]) == ("error", "cert_missing")
    assert (status["names"], status["expires"], status["address"]) == ([], None, None)
    assert status["public_url_covered"] is None and status["dns"] is None


def test_failed_reload_stays_on_with_a_problem(tmp_path):
    tls = _tls(tmp_path)
    tls.problem = "key_mismatch"
    status = _status(tls)
    assert (status["state"], status["problem"]) == ("on", "key_mismatch")


def test_wildcard_only_has_no_address(tmp_path):
    status = _status(_tls(tmp_path, "DNS:*.example.com"))
    assert status["address"] is None and status["dns"] is None


@pytest.mark.parametrize("url, covered", [
    ("https://a.example.com", True),
    ("https://A.Example.com:9000", True),
    ("https://a.b.example.com", False),
    ("https://example.com", False),
])
def test_wildcard_covers_one_label(tmp_path, url, covered):
    status = _status(_tls(tmp_path, "DNS:*.example.com"), url)
    assert status["public_url_covered"] is covered
    assert status["address"] == (url if covered else None)


def test_public_url_with_port_matches_by_hostname(tmp_path):
    url = "https://roomencore.example.com:9443"
    status = _status(_tls(tmp_path), url)
    assert status["public_url_covered"] is True and status["address"] == url
    assert status["dns"]["name"] == "roomencore.example.com"


def test_uncovered_public_url_falls_back_to_certificate(tmp_path):
    status = _status(_tls(tmp_path), "https://other.example.com")
    assert status["public_url_covered"] is False
    assert status["address"] == "https://roomencore.example.com:8584"


@pytest.mark.parametrize("url, server_port, mismatch", [
    ("https://roomencore.example.com", 8584, True),
    ("https://roomencore.example.com:9443", 8584, True),
    ("https://roomencore.example.com:8584", 8584, False),
    ("https://roomencore.example.com", 443, False),
    ("https://other.example.com", 8584, False),  # not the address in use
    (None, 8584, False),
])
def test_port_mismatch(tmp_path, url, server_port, mismatch):
    status = _status(_tls(tmp_path), url, server_port=server_port)
    assert status["port_mismatch"] is mismatch


def test_no_port_mismatch_when_the_name_points_elsewhere(tmp_path):
    status = _status(_tls(tmp_path), "https://roomencore.example.com",
                     resolve=lambda _: ["192.168.1.9"])
    assert status["port_mismatch"] is False


def test_endpoint_compares_with_the_configured_port(tmp_path, monkeypatch):
    seen = []
    monkeypatch.setattr("roomencore.api.settings.https_status",
                        lambda *args: seen.append(args[2:]) or {})
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN, port=9000))
    TestClient(app, base_url="http://testserver:1234").get(URL, headers=AUTH)
    assert seen == [(1234, 9000)]


def test_endpoint_puts_the_request_port_in_the_address(tmp_path, monkeypatch):
    monkeypatch.setattr(socket, "getaddrinfo", lambda *a, **k: [])
    cert, key = make_cert(tmp_path, "DNS:roomencore.example.com")
    app = create_app(Settings(data_dir=tmp_path, token=TOKEN, certfile=cert, keyfile=key))
    body = TestClient(app, base_url="http://testserver:1234").get(URL, headers=AUTH).json()
    assert body["address"] == "https://roomencore.example.com:1234"


@pytest.mark.parametrize("addresses, lan, here", [
    (["192.168.1.9"], LAN, False), ([LAN], None, None)])
def test_points_here(tmp_path, addresses, lan, here):
    status = _status(_tls(tmp_path), resolve=lambda _: addresses, lan=lambda: lan)
    assert status["dns"]["points_here"] is here


def test_failing_lookup(tmp_path):
    def fail(_):
        raise OSError("no such name")

    dns = _status(_tls(tmp_path), resolve=fail)["dns"]
    assert dns["addresses"] == [] and dns["points_here"] is False


def test_slow_lookup(tmp_path):
    release = threading.Event()

    def slow(_):
        release.wait(5)
        return [LAN]

    try:
        dns = _status(_tls(tmp_path), resolve=slow, timeout_s=0.05)["dns"]
    finally:
        release.set()
    assert dns["addresses"] == []


def test_endpoint(tmp_path):
    client = TestClient(create_app(Settings(data_dir=tmp_path, token=TOKEN)))
    assert client.get(URL).status_code == 401
    response = client.get(URL, headers=AUTH)
    assert response.status_code == 200 and response.json()["state"] == "off"


def test_endpoint_uses_saved_address(tmp_path):
    client = TestClient(create_app(Settings(data_dir=tmp_path, token=TOKEN)), headers=AUTH)
    client.put("/api/v1/settings/public-url", json={"url": "https://roomencore.example.com"})
    body = client.get(URL).json()
    assert body["state"] == "external"
    assert body["address"] == "https://roomencore.example.com"
