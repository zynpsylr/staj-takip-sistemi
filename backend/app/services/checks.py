"""Başvurunun kural tabanlı (kod) kontrolleri.

Numaralar dokümandaki 24 maddelik taslak listeyle aynıdır. Belge görüntüsü gerektiren maddeler
(1, 2, 3, 14-20) services/ai.py tarafından doldurulur. Hiçbir kontrol başvuruyu reddetmez;
yalnızca hocaya uyarı üretir.
"""

import re
from dataclasses import asdict, dataclass
from datetime import date, timedelta

from email_validator import EmailNotValidError, validate_email

from . import calendar as cal
from . import submission_policy

OK, WARN, UNKNOWN = "ok", "uyari", "bilinmiyor"


@dataclass
class CheckResult:
    no: int
    title: str
    result: str
    message: str = ""
    source: str = "kod"

    def dict(self) -> dict:
        return asdict(self)


def valid_tc(tc: str) -> bool:
    """T.C. kimlik numarası algoritması."""
    if not re.fullmatch(r"[1-9]\d{10}", tc or ""):
        return False
    d = [int(c) for c in tc]
    if ((sum(d[0:9:2]) * 7) - sum(d[1:8:2])) % 10 != d[9]:
        return False
    return sum(d[:10]) % 10 == d[10]


def normalize_phone(phone: str) -> str:
    digits = re.sub(r"\D", "", phone or "")
    if digits.startswith("90") and len(digits) == 12:
        digits = "0" + digits[2:]
    if len(digits) == 10 and digits.startswith("5"):
        digits = "0" + digits
    return digits


def valid_mobile(phone: str) -> bool:
    return bool(re.fullmatch(r"05\d{9}", normalize_phone(phone)))


def valid_email(addr: str) -> bool:
    try:
        validate_email(addr or "", check_deliverability=False)
        return True
    except EmailNotValidError:
        return False


def valid_iban(iban: str) -> bool:
    """TR IBAN: 26 karakter, mod-97 kontrolü."""
    s = re.sub(r"\s", "", (iban or "")).upper()
    if not re.fullmatch(r"TR\d{24}", s):
        return False
    rearranged = s[4:] + s[:4]
    num = "".join(str(int(c, 36)) for c in rearranged)
    return int(num) % 97 == 1


def application_window(kind: str, applied_on: date, start: date) -> list[str]:
    """Başvuru zamanı kuralları; ihlal mesajlarını döndürür."""
    problems = []
    if kind == "yaz":
        window_start, window_end = date(applied_on.year, 6, 1), date(applied_on.year, 7, 15)
        if not (window_start <= applied_on <= window_end):
            problems.append("Yaz stajı başvuruları 1 Haziran - 15 Temmuz arasında yapılır.")
    elif applied_on.day > 10:
        problems.append("Dönem içi staj başvuruları her ayın 10'una kadar yapılır.")
    lead = (start - applied_on).days
    timing = submission_policy.delivery_timing(start, applied_on)
    if timing.state == "kapali":
        problems.append("Normal teslim süresi en az 15 takvim günü; son sınır 10 takvim günü.")
    elif timing.state == "esnek":
        problems.append(f"Geç teslim izni: başlangıca {lead} takvim günü kaldı (normal süre en az 15 gün).")
    elif lead > 30:
        problems.append(f"Evrak başlangıçtan en fazla 30 gün önce verilmeli (kalan: {lead} gün).")
    return problems


def run_rule_checks(app, periods: list[cal.Period], applied_on: date, has_ek2: bool,
                    previous_days: float = 0, required_days: int = 20, total_days: int = 40) -> list[CheckResult]:
    r: list[CheckResult] = []

    r.append(CheckResult(4, "T.C. kimlik numarası geçerli", OK if valid_tc(app.tc_no) else WARN,
                         "" if valid_tc(app.tc_no) else "Numara 11 hane değil ya da kontrol basamakları tutmuyor."))
    r.append(CheckResult(5, "Cep telefonu geçerli", OK if valid_mobile(app.phone) else WARN,
                         "" if valid_mobile(app.phone) else "05xx ile başlayan 11 haneli numara bekleniyor."))
    r.append(CheckResult(6, "E-posta adresi geçerli", OK if valid_email(app.email) else WARN))

    monday = app.start_date.weekday() == 0
    r.append(CheckResult(7, "Başlangıç günü pazartesi", OK if monday else WARN,
                         "" if monday else "Özel bir neden yoksa staj pazartesi başlar."))

    blocks = cal.blocking_periods(app.start_date, app.end_date, periods)
    r.append(CheckResult(8, "Sınav / bütünleme dönemiyle çakışmıyor", WARN if blocks else OK,
                         "; ".join(f"{p.label} ({p.start:%d.%m.%Y}-{p.end:%d.%m.%Y})" for p in blocks)))

    weekdays = app.weekdays if app.kind.value == "donem_ici" else None
    try:
        expected_end = cal.compute_end_date(app.start_date, app.work_days, periods, app.saturday_included, weekdays)
        end_ok = expected_end == app.end_date
        r.append(CheckResult(9, "Bitiş tarihi iş günü ve tatillere göre doğru", OK if end_ok else WARN,
                             "" if end_ok else f"Hesaplanan bitiş: {expected_end:%d.%m.%Y}"))
    except ValueError as e:
        r.append(CheckResult(9, "Bitiş tarihi iş günü ve tatillere göre doğru", WARN, str(e)))

    days_ok = app.work_days >= required_days and previous_days + app.work_days <= total_days
    msg = ""
    if app.kind.value == "yaz" and app.work_days != submission_policy.SUMMER_WORK_DAYS:
        days_ok = False
        msg = "Yaz stajı tam 20 iş günü olmalı."
    elif app.work_days < required_days:
        msg = f"Bir staj en az {required_days} iş günü olmalı."
    elif previous_days + app.work_days > total_days:
        msg = f"Önceki stajlarla toplam {previous_days + app.work_days:g} gün; gereken {total_days}."
    r.append(CheckResult(10, "İş günü sayısı yeterli", OK if days_ok else WARN, msg))

    actual = cal.count_work_days(app.start_date, app.end_date, periods, app.saturday_included, weekdays)
    sat_ok = actual >= app.work_days
    r.append(CheckResult(11, "Cumartesi tercihi ve gün sayısı tutarlı", OK if sat_ok else WARN,
                         "" if sat_ok else f"Tarih aralığında {actual:g} iş günü var, formda {app.work_days:g} yazıyor."))

    if app.kind.value == "donem_ici":
        wd = app.weekdays or []
        ok12 = len(wd) >= 3
        r.append(CheckResult(12, "Dönem içi stajda haftada en az 3 gün", OK if ok12 else WARN,
                             "" if ok12 else "Haftada en az 3 gün seçilmeli; zorunlu dersi olan günler hocaca kontrol edilir."))
    else:
        r.append(CheckResult(12, "Dönem içi staj kuralları", OK, "Yaz stajı, uygulanmaz."))

    ek3_missing = [name for name, v in [("doğum tarihi", app.birth_date), ("telefon", app.phone),
                                         ("e-posta", app.email), ("işletme adresi", app.company_address),
                                         ("personel sayısı", app.company_staff_count),
                                         ("işletme telefonu", app.company_contact_phone)] if not v]
    ek2_doc = any(d.kind.value == "ek2" and d.active for d in app.documents)
    if app.paid:
        r.append(CheckResult(21, "Ücretli stajda imzalı EK-2 yüklenmiş", OK if ek2_doc else WARN,
                             "" if ek2_doc else "Ücretli staj: öğrenci ve firma imzalı EK-2 eksik."))
    else:
        r.append(CheckResult(21, "Ücretli stajda imzalı EK-2 yüklenmiş", OK, "Ücretsiz staj, gerekmez."))
    if app.paid:
        bank_ok = all([app.tax_no, app.tax_office, app.bank_name, app.iban])
        r.append(CheckResult(23, "Ücretli stajda vergi/banka bilgileri ve IBAN",
                             OK if bank_ok and valid_iban(app.iban or "") else WARN,
                             "" if bank_ok else "Vergi no, vergi dairesi, banka ve IBAN gerekli."))
    else:
        r.append(CheckResult(23, "IBAN", OK, "Ücretsiz staj, gerekmez."))
    r.append(CheckResult(22, "EK-3 alanları dolu", WARN if ek3_missing else OK,
                         "Eksik: " + ", ".join(ek3_missing) if ek3_missing else ""))
    return r


def next_monday(d: date) -> date:
    return d + timedelta(days=(7 - d.weekday()) % 7)
