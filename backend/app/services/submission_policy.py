"""Başvuru gönderim süresi (takvim günü) ve yaz stajı süresi (iş günü)."""
from datetime import date, datetime, timedelta, timezone

from ..schemas import DeliveryTimingOut

NORMAL_LEAD_DAYS = 15
MIN_LEAD_DAYS = 10
SUMMER_WORK_DAYS = 20
TR_TIME = timezone(timedelta(hours=3))


def today() -> date:
    return datetime.now(TR_TIME).date()


def delivery_timing(start: date, on: date | None = None) -> DeliveryTimingOut:
    days_left = (start - (on if on is not None else today())).days
    state = "kapali" if days_left < MIN_LEAD_DAYS else "esnek" if days_left < NORMAL_LEAD_DAYS else "normal"
    return DeliveryTimingOut(days_left=days_left, state=state,
        normal_deadline=start - timedelta(days=NORMAL_LEAD_DAYS),
        final_deadline=start - timedelta(days=MIN_LEAD_DAYS))
