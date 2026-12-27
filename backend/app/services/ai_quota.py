"""Günlük yapay zekâ çağrı sınırı: herkese açık demoda anahtarın kotası tek kişi tarafından bitirilmesin.

Sayaç bellektedir; sunucu yeniden başlayınca sıfırlanır.
"""

import threading
from datetime import date

from ..config import get_settings


class QuotaExceeded(ValueError):
    pass


_lock = threading.Lock()
_day: date | None = None
_used = 0


def use() -> None:
    """Bir çağrı hakkı kullanır; bugünkü hak bittiyse QuotaExceeded verir. AI_DAILY_LIMIT=0 sınırsızdır."""
    global _day, _used
    limit = get_settings().ai_daily_limit
    if limit <= 0:
        return
    with _lock:
        if _day != date.today():
            _day, _used = date.today(), 0
        if _used >= limit:
            raise QuotaExceeded("Günlük yapay zekâ sınırı doldu")
        _used += 1
