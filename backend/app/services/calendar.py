"""Staj iş günü hesabı.

Kurallar (BAUN Bilgisayar Mühendisliği Staj El Kitabı ve komisyon):
- Hafta 5 iş günüdür; cumartesi yalnızca firma cumartesi çalışıyorsa sayılır.
- Resmi tatiller sayılmaz; o gün bir sonraki haftaya eklenir (bitiş tarihi kayar).
- Arife günleri yarım gün sayılır.
- Dönem içi stajda yalnızca öğrencinin seçtiği hafta günleri sayılır.
"""

from dataclasses import dataclass
from datetime import date, timedelta

from ..models import CalendarKind


@dataclass(frozen=True)
class Period:
    kind: CalendarKind
    start: date
    end: date
    label: str

    def contains(self, d: date) -> bool:
        return self.start <= d <= self.end


# Her yıl aynı güne denk gelen resmi tatiller (ay, gün, tür, ad).
FIXED_HOLIDAYS = [
    (1, 1, CalendarKind.TATIL, "Yılbaşı"),
    (4, 23, CalendarKind.TATIL, "Ulusal Egemenlik ve Çocuk Bayramı"),
    (5, 1, CalendarKind.TATIL, "Emek ve Dayanışma Günü"),
    (5, 19, CalendarKind.TATIL, "Atatürk'ü Anma, Gençlik ve Spor Bayramı"),
    (7, 15, CalendarKind.TATIL, "Demokrasi ve Milli Birlik Günü"),
    (8, 30, CalendarKind.TATIL, "Zafer Bayramı"),
    (10, 28, CalendarKind.ARIFE, "Cumhuriyet Bayramı arifesi"),
    (10, 29, CalendarKind.TATIL, "Cumhuriyet Bayramı"),
]


def fixed_holidays(year: int) -> list[Period]:
    return [Period(kind, date(year, m, d), date(year, m, d), label) for m, d, kind, label in FIXED_HOLIDAYS]


def day_value(d: date, periods: list[Period], saturday: bool, weekdays: list[int] | None = None) -> float:
    """Bir günün kaç iş günü sayıldığı: 0, 0.5 veya 1."""
    wd = d.weekday()
    if weekdays is not None:
        if wd not in weekdays:
            return 0.0
    elif wd == 6 or (wd == 5 and not saturday):
        return 0.0
    all_periods = periods + fixed_holidays(d.year)
    if any(p.kind == CalendarKind.TATIL and p.contains(d) for p in all_periods):
        return 0.0
    if any(p.kind == CalendarKind.ARIFE and p.contains(d) for p in all_periods):
        return 0.5
    return 1.0


def compute_end_date(
    start: date, work_days: float, periods: list[Period], saturday: bool = False, weekdays: list[int] | None = None
) -> date:
    """Başlangıçtan itibaren `work_days` iş günü dolduğunda stajın biteceği tarih."""
    if work_days <= 0:
        raise ValueError("İş günü sayısı pozitif olmalı")
    total, d = 0.0, start
    for _ in range(3660):  # 10 yıl güvenlik sınırı
        total += day_value(d, periods, saturday, weekdays)
        if total >= work_days:
            return d
        d += timedelta(days=1)
    raise ValueError("Bitiş tarihi hesaplanamadı")


def count_work_days(
    start: date, end: date, periods: list[Period], saturday: bool = False, weekdays: list[int] | None = None
) -> float:
    total, d = 0.0, start
    while d <= end:
        total += day_value(d, periods, saturday, weekdays)
        d += timedelta(days=1)
    return total


def blocking_periods(start: date, end: date, periods: list[Period]) -> list[Period]:
    """Staj aralığıyla çakışan sınav/bütünleme dönemleri."""
    return [p for p in periods if p.kind == CalendarKind.SINAV and p.start <= end and start <= p.end]


def earliest_summer_start(year: int, periods: list[Period]) -> date | None:
    """O yılın son sınav (bütünleme) döneminden sonraki ilk pazartesi."""
    exams = [p for p in periods if p.kind == CalendarKind.SINAV and p.end.year == year and p.end.month in (6, 7, 8)]
    if not exams:
        return None
    d = max(p.end for p in exams) + timedelta(days=1)
    while d.weekday() != 0:
        d += timedelta(days=1)
    return d


SOURCE_URL = "https://oidb.balikesir.edu.tr/akademik-takvim"


def academic_years(periods: list[Period]) -> list[str]:
    """Takvimdeki güz yarıyıllarından öğretim yıllarını çıkarır: ["2025-2026", "2026-2027"]."""
    return sorted({f"{p.start.year}-{p.start.year + 1}" for p in periods
                   if p.kind == CalendarKind.DERS and p.start.month >= 8})


def year_overview(year: str, periods: list[Period]) -> dict:
    """Bir öğretim yılının staj açısından özeti: dönemler, sınavlar, tatiller ve staj pencereleri."""
    y0 = int(year[:4])
    lo, hi = date(y0, 9, 1), date(y0 + 1, 8, 31)
    inside = [p for p in periods if lo <= p.start <= hi]
    inside += [p for y in (y0, y0 + 1) for p in fixed_holidays(y) if lo <= p.start <= hi]
    inside = sorted(set(inside), key=lambda p: (p.start, p.end))

    def items(kinds):
        return [{"kind": p.kind.value, "start": p.start, "end": p.end, "label": p.label}
                for p in inside if p.kind in kinds]

    summer_start = earliest_summer_start(y0 + 1, periods)
    next_fall = min((p.start for p in periods if p.kind == CalendarKind.DERS and p.start.year == y0 + 1
                     and p.start.month >= 8), default=None)
    exams = [p for p in inside if p.kind == CalendarKind.SINAV]
    return {
        "year": year,
        "terms": items({CalendarKind.DERS}),
        "exams": items({CalendarKind.SINAV}),
        "holidays": items({CalendarKind.TATIL, CalendarKind.ARIFE}),
        "summer": {
            "earliest_start": summer_start,
            "ends_before": next_fall,
            "after_exam": max((p.end for p in exams if p.end.month in (6, 7, 8)), default=None),
            "application": {"start": date(y0 + 1, 6, 1), "end": date(y0 + 1, 7, 15)},
        },
        "source": SOURCE_URL,
    }
