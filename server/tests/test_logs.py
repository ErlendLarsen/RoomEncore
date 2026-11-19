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


def test_addon_https_is_opt_in():
    cfg = yaml.safe_load((Path(__file__).parents[2] / "addon/roomencore/config.yaml").read_text())
    assert cfg["options"] == {"certfile": "", "keyfile": "", "country": "us"}
    assert cfg["schema"] == {"certfile": "str?", "keyfile": "str?", "country": "str"}
