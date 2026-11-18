"""Keep the API token out of logs: the WebSocket carries it in the query string."""

import logging
import re

_TOKEN = re.compile(r"(token=)[^&\s\"]+")


class RedactToken(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        message = record.getMessage()
        if "token=" in message:
            record.msg, record.args = _TOKEN.sub(r"\1***", message), None
        return True
