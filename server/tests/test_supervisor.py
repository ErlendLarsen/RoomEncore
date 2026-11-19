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
         "config": {"host": "127.0.0.1", "port": 9000, "token": TOKEN}})]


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
