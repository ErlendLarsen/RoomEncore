"""Keep the API token out of logs: the WebSocket carries it in the query string."""

import logging
import re

_TOKEN = re.compile(r"(token=)[^&\s\"]+")


def _redact(value):
    return _TOKEN.sub(r"\1***", value) if isinstance(value, str) and "token=" in value else value


class RedactToken(logging.Filter):
    """Redact inside msg and args, keeping args' shape: uvicorn's access formatter unpacks them."""

    def filter(self, record: logging.LogRecord) -> bool:
        record.msg = _redact(record.msg)
        if isinstance(record.args, tuple):
            record.args = tuple(_redact(a) for a in record.args)
        elif isinstance(record.args, dict):
            record.args = {k: _redact(v) for k, v in record.args.items()}
        return True
