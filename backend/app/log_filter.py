"""Sunucu günlüğüne doğrulama ve şifre bağlantısı kodları yazılmasın."""

import logging
import re

TOKEN = re.compile(r"(token=)[^&\s\"]+")


class HideTokens(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.args, tuple):
            record.args = tuple(TOKEN.sub(r"\1***", a) if isinstance(a, str) else a for a in record.args)
        return True


def hide_tokens_in_access_log() -> None:
    logger = logging.getLogger("uvicorn.access")
    if not any(isinstance(f, HideTokens) for f in logger.filters):
        logger.addFilter(HideTokens())
