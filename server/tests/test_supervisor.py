import logging

from roomencore.config import Settings
from roomencore.supervisor import announce

TOKEN = "secret-api-token"


class Recorder:
    def __init__(self, exc=None):
        self.calls, self.exc = [], exc

    async def __call__(self, url, headers, body):
        self.calls.append((url, headers, body))
        if self.exc:
            raise self.exc


async def test_no_supervisor_token_does_nothing():
    post = Recorder()
    await announce(Settings(), TOKEN, post)
    assert post.calls == []


async def test_posts_discovery():
    post = Recorder()
    await announce(Settings(port=9000, supervisor_token="sup"), TOKEN, post)
    assert post.calls == [(
        "http://supervisor/discovery",
        {"Authorization": "Bearer sup"},
        {"service": "roomencore",
         "config": {"host": "127.0.0.1", "port": 9000, "token": TOKEN, "ssl": False}})]


async def test_ssl_true_when_tls_configured(tmp_path):
    cert, key = tmp_path / "cert.pem", tmp_path / "key.pem"
    cert.write_text("c")
    key.write_text("k")
    post = Recorder()
    await announce(Settings(supervisor_token="sup", certfile=cert, keyfile=key), TOKEN, post)
    assert post.calls[0][2]["config"]["ssl"] is True


async def test_ssl_false_when_cert_missing(tmp_path):
    post = Recorder()
    await announce(Settings(supervisor_token="sup", certfile=tmp_path / "no.pem",
                            keyfile=tmp_path / "no.key"), TOKEN, post)
    assert post.calls[0][2]["config"]["ssl"] is False


async def test_advertise_host_wins():
    post = Recorder()
    await announce(Settings(supervisor_token="sup", advertise_host="192.168.1.5"), TOKEN, post)
    assert post.calls[0][2]["config"]["host"] == "192.168.1.5"


async def test_failure_logs_warning_without_secrets(caplog):
    post = Recorder(RuntimeError(f"boom {TOKEN} supsecret"))
    with caplog.at_level(logging.DEBUG):
        await announce(Settings(supervisor_token="supsecret"), TOKEN, post)
    assert any(r.levelno == logging.WARNING for r in caplog.records)
    assert TOKEN not in caplog.text and "supsecret" not in caplog.text


def test_settings_from_env(tmp_path):
    s = Settings.from_env({"SUPERVISOR_TOKEN": "t", "ROOMENCORE_ADVERTISE_HOST": "h"},
                          options_path=tmp_path / "none")
    assert (s.supervisor_token, s.advertise_host) == ("t", "h")


async def test_core_country_reads_supervisor():
    from roomencore.supervisor import core_country

    def getter(body):
        async def get(url, headers):
            # HA pushes its country to the Supervisor; /core/info has no country field.
            assert url == "http://supervisor/supervisor/info"
            assert headers == {"Authorization": "Bearer sup"}
            if isinstance(body, Exception):
                raise body
            return body
        return get
    info = {"result": "ok", "data": {"version": "2026.11.0", "channel": "stable",
                                     "timezone": "Europe/Oslo", "country": "NO"}}
    assert await core_country("sup", get=getter(info)) == "no"
    assert await core_country("sup", get=getter(RuntimeError("down"))) is None
    assert await core_country("sup", get=getter({"data": {"country": None}})) is None


class FakeGet:
    def __init__(self, body=None, exc=None):
        self.body, self.exc, self.urls = body, exc, []

    async def __call__(self, url, headers):
        self.urls.append(url)
        if self.exc:
            raise self.exc
        return self.body


async def test_core_location_reads_core_config():
    from roomencore.settings.store import Location
    from roomencore.supervisor import core_location
    get = FakeGet({"latitude": 59.9, "longitude": 10.7, "time_zone": "Europe/Oslo"})
    assert await core_location("sup", get) == Location(59.9, 10.7, "Europe/Oslo", "ha")
    assert get.urls == ["http://supervisor/core/api/config"]
    assert await core_location("sup", FakeGet(exc=RuntimeError("x"))) is None
    assert await core_location("sup", FakeGet({"latitude": None})) is None
