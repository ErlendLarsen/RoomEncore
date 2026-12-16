import os
import ssl
import subprocess

import pytest
from fastapi.testclient import TestClient

from roomencore.app import create_app
from roomencore.certificate import CertInfo, Tls, pair_problem, read_cert
from roomencore.config import Settings, tls_files

from .certs import make_cert


def _builder(cert, key):
    def build() -> ssl.SSLContext:
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(cert, key)
        return context
    return build


def _other(tmp_path, san="DNS:other.example.com"):
    (tmp_path / "other").mkdir()
    return make_cert(tmp_path / "other", san)


def _encrypt(key, out):
    subprocess.run(["openssl", "pkey", "-in", str(key), "-aes256", "-passout", "pass:x",
                    "-out", str(out)], check=True, capture_output=True)


def test_good_pair_and_nothing_configured(tmp_path):
    cert, key = make_cert(tmp_path)
    assert pair_problem(cert, key) is None
    assert pair_problem(None, None) is None
    tls = Tls(Settings())
    assert (tls.configured, tls.serving, tls.problem, tls.info) == (False, False, None, None)


def test_missing_files_and_single_setting(tmp_path):
    cert, key = make_cert(tmp_path)
    no = tmp_path / "no.pem"
    assert pair_problem(no, key) == "cert_missing"
    assert pair_problem(cert, no) == "key_missing"
    assert pair_problem(tmp_path, key) == "cert_missing"
    assert pair_problem(None, key) == "cert_missing"
    assert pair_problem(cert, None) == "key_missing"
    tls = Tls(Settings(certfile=cert))
    assert (tls.configured, tls.serving, tls.problem) == (True, False, "key_missing")
    assert tls.info is not None


def test_garbage_files(tmp_path):
    cert, key = make_cert(tmp_path)
    bad = tmp_path / "bad.pem"
    bad.write_text("not a pem file")
    assert pair_problem(bad, key) == "cert_unreadable"
    assert pair_problem(cert, bad) == "cert_unreadable"


def test_key_of_another_certificate(tmp_path):
    cert, _ = make_cert(tmp_path)
    _, other_key = _other(tmp_path)
    assert pair_problem(cert, other_key) == "key_mismatch"


def test_key_of_another_type_is_a_mismatch(tmp_path):
    cert, _ = make_cert(tmp_path)
    (tmp_path / "ec").mkdir()
    _, ec_key = make_cert(tmp_path / "ec",
                          newkey=("ec", "-pkeyopt", "ec_paramgen_curve:prime256v1"))
    assert pair_problem(cert, ec_key) == "key_mismatch"


def test_damaged_chain_is_not_a_mismatch(tmp_path):
    cert, key = make_cert(tmp_path)
    cert.write_text(cert.read_text()
                    + "-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n")
    assert pair_problem(cert, key) == "cert_unreadable"


def test_weak_key_is_not_a_mismatch(tmp_path):
    assert pair_problem(*make_cert(tmp_path, newkey=("rsa:512",))) == "cert_unreadable"


def test_encrypted_key_never_prompts(tmp_path):
    cert, key = make_cert(tmp_path)
    locked = tmp_path / "locked.pem"
    _encrypt(key, locked)
    assert pair_problem(cert, locked) == "key_encrypted"


@pytest.mark.skipif(os.geteuid() == 0, reason="root reads every file")
@pytest.mark.parametrize("which", ["cert", "key", "folder"])
def test_files_the_process_may_not_read(tmp_path, which):
    folder = tmp_path / "tls"
    folder.mkdir()
    cert, key = make_cert(folder)
    locked = {"cert": cert, "key": key, "folder": folder}[which]
    mode = locked.stat().st_mode
    locked.chmod(0)
    try:
        settings = Settings(data_dir=tmp_path, certfile=cert, keyfile=key)
        tls = Tls(settings)
        assert (tls.serving, tls.problem) == (False, "cert_unreadable")
        assert (tls.info is None) == (which != "key")
        assert tls_files(settings) is None
        with TestClient(create_app(settings)) as client:
            assert client.get("/api/v1/health").json()["https_url"] is None
    finally:
        locked.chmod(mode)


def test_read_cert(tmp_path):
    cert, _ = make_cert(tmp_path, "DNS:*.example.com,DNS:music.example.com")
    info = read_cert(cert)
    assert info.names == ("*.example.com", "music.example.com")
    end = subprocess.run(["openssl", "x509", "-enddate", "-noout", "-in", str(cert)],
                         check=True, capture_output=True, text=True).stdout
    assert info == CertInfo(info.names, ssl.cert_time_to_seconds(end.strip().split("=")[1]))
    assert read_cert(tmp_path / "missing.pem") is None


def test_read_expired_cert(tmp_path):
    cert, key = tmp_path / "cert.pem", tmp_path / "key.pem"
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
                    "-not_before", "20200101000000Z", "-not_after", "20200102000000Z",
                    "-subj", "/CN=old.example.com", "-addext",
                    "subjectAltName=DNS:old.example.com", "-keyout", str(key),
                    "-out", str(cert)], check=True, capture_output=True)
    tls = Tls(Settings(certfile=cert, keyfile=key))
    assert tls.serving and tls.problem is None
    assert tls.info == CertInfo(("old.example.com",),
                                ssl.cert_time_to_seconds("Jan  2 00:00:00 2020 GMT"))


def test_half_written_renewal_recovers(tmp_path):
    cert, key = make_cert(tmp_path)
    new_cert, new_key = _other(tmp_path)
    tls = Tls(Settings(certfile=cert, keyfile=key))
    build = _builder(cert, key)
    cert.write_bytes(new_cert.read_bytes())
    assert tls.reload_if_changed(build) is None
    assert (tls.serving, tls.problem) == (True, "key_mismatch")
    assert tls.info.names == ("music.example.com",)
    key.write_bytes(new_key.read_bytes())
    assert tls.reload_if_changed(build) is not None
    assert (tls.serving, tls.problem) == (True, None)
    assert tls.info.names == ("other.example.com",)


def test_problem_clears_when_the_served_files_come_back(tmp_path):
    cert, key = make_cert(tmp_path)
    link = tmp_path / "live.pem"
    link.symlink_to(cert)
    tls = Tls(Settings(certfile=link, keyfile=key))
    build = _builder(link, key)
    link.unlink()
    link.symlink_to(_other(tmp_path)[0])
    assert tls.reload_if_changed(build) is None
    assert tls.problem == "key_mismatch"
    link.unlink()
    link.symlink_to(cert)
    assert tls.reload_if_changed(build) is None
    assert (tls.serving, tls.problem) == (True, None)


def test_health_keeps_the_https_url_during_a_half_written_renewal(tmp_path):
    cert, key = make_cert(tmp_path)
    client = TestClient(create_app(Settings(data_dir=tmp_path, certfile=cert, keyfile=key)))
    cert.write_bytes(_other(tmp_path, "DNS:music.example.com")[0].read_bytes())
    assert client.get("/api/v1/health").json()["https_url"] == "https://music.example.com"
