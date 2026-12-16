import logging
from pathlib import Path

import yaml

from roomencore.logs import RedactToken


def test_token_in_access_lines_is_redacted():
    args = ("1.2.3.4:5", "/api/v1/ws?token=s3cret&x=1")
    rec = logging.LogRecord("uvicorn.error", logging.INFO, "", 0,
                            '%s - "WebSocket %s" [accepted]', args, None)
    assert RedactToken().filter(rec)
    assert rec.getMessage() == '1.2.3.4:5 - "WebSocket /api/v1/ws?token=***&x=1" [accepted]'


def test_access_lines_keep_their_args_for_uvicorn():
    # uvicorn's access formatter unpacks record.args; replacing them broke every art log line.
    args = ("1.2.3.4:5", "GET", "/api/v1/art?u=http%3A%2F%2Fx&token=s3cret", "1.1", 200)
    fmt = '%s - "%s %s HTTP/%s" %d'
    rec = logging.LogRecord("uvicorn.access", logging.INFO, "", 0, fmt, args, None)
    assert RedactToken().filter(rec)
    assert isinstance(rec.args, tuple) and len(rec.args) == 5
    assert rec.args[2] == "/api/v1/art?u=http%3A%2F%2Fx&token=***"
    assert "s3cret" not in rec.getMessage()


def test_token_in_the_message_itself_is_redacted():
    rec = logging.LogRecord("x", logging.INFO, "", 0, "open /ws?token=s3cret", None, None)
    assert RedactToken().filter(rec)
    assert rec.getMessage() == "open /ws?token=***"


def test_addon_https_is_opt_in():
    cfg = yaml.safe_load((Path(__file__).parents[2] / "addon/roomencore/config.yaml").read_text())
    assert cfg["options"] == {"certfile": "", "keyfile": ""}
    assert cfg["schema"] == {"certfile": "str?", "keyfile": "str?"}


def test_addon_options_are_explained():
    addon = Path(__file__).parents[2] / "addon/roomencore"
    cfg = yaml.safe_load((addon / "config.yaml").read_text())
    texts = yaml.safe_load((addon / "translations/en.yaml").read_text())["configuration"]
    for key in cfg["schema"]:
        assert texts[key]["name"] and texts[key]["description"]


def test_bearer_header_in_handshake_debug_is_redacted():
    # websockets logs request headers at DEBUG on uvicorn.error, args shape ("%s %s", name, value).
    rec = logging.LogRecord("uvicorn.error", logging.DEBUG, "", 0, "< %s: %s",
                            ("authorization", "Bearer s3cretvalue"), None)
    assert RedactToken().filter(rec)
    assert rec.getMessage() == "< authorization: Bearer ***"


def test_registered_secret_is_redacted_anywhere():
    redact = RedactToken()
    redact.add_secrets(lambda: ["api-token-123"])
    rec = logging.LogRecord("x", logging.DEBUG, "", 0, "saw %s", ("x api-token-123 y",), None)
    assert redact.filter(rec)
    assert rec.getMessage() == "saw x *** y"


def test_notify_access_log_quiet():
    from roomencore.__main__ import configure_logging
    configure_logging("info")
    assert logging.getLogger("aiohttp.access").getEffectiveLevel() >= logging.WARNING
