"""Başlangıç verisi: BAUN 2025-2026 lisans akademik takvimi (genel birimler) ve dini bayramlar.

Kaynak: https://baunwebapi.balikesir.edu.tr/uploads/1751277395930.pdf
Sabit resmi tatiller (1 Ocak, 23 Nisan, ...) services/calendar.py içinde her yıl için otomatik eklenir.
2026-2027 takvimi yayımlanınca komisyon ekrandan ekler.
"""

from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import CalendarEntry, CalendarKind as K

ENTRIES = [
    (K.DERS, date(2025, 9, 15), date(2026, 1, 2), "2025-2026 Güz yarıyılı"),
    (K.SINAV, date(2026, 1, 5), date(2026, 1, 16), "Güz yarıyıl sonu sınavları"),
    (K.SINAV, date(2026, 1, 26), date(2026, 2, 1), "Güz bütünleme sınavları"),
    (K.DERS, date(2026, 2, 9), date(2026, 6, 9), "2025-2026 Bahar yarıyılı"),
    (K.SINAV, date(2026, 6, 10), date(2026, 6, 23), "Bahar yarıyıl sonu sınavları"),
    (K.SINAV, date(2026, 7, 1), date(2026, 7, 7), "Bahar bütünleme sınavları"),
    (K.ARIFE, date(2026, 3, 19), date(2026, 3, 19), "Ramazan Bayramı arifesi"),
    (K.TATIL, date(2026, 3, 20), date(2026, 3, 22), "Ramazan Bayramı"),
    (K.ARIFE, date(2026, 5, 26), date(2026, 5, 26), "Kurban Bayramı arifesi"),
    (K.TATIL, date(2026, 5, 27), date(2026, 5, 30), "Kurban Bayramı"),
]


def seed_calendar(db: Session) -> None:
    if db.scalar(select(CalendarEntry).limit(1)) is not None:
        return
    db.add_all(CalendarEntry(kind=k, start=s, end=e, label=label) for k, s, e, label in ENTRIES)
    db.commit()
