"""Başlangıç verisi: BAUN 2025-2026 lisans akademik takvimi (genel birimler) ve dini bayramlar.

Kaynak: https://baunwebapi.balikesir.edu.tr/uploads/1751277395930.pdf
Sabit resmi tatiller (1 Ocak, 23 Nisan, ...) services/calendar.py içinde her yıl için otomatik eklenir.
Sonraki yılların takvimini komisyon Akademik takvim ekranından ekler.
"""

import re
from datetime import date

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .models import CalendarEntry, CalendarKind as K, Role, User
from .security import hash_password
from .services.app_settings import get_json, set_json

# Kaynak: oidb.balikesir.edu.tr/akademik-takvim, Mühendislik Fakültesinin bulunduğu
# bölüm (2025-2026: 29.08.2025 Senato kararıyla güncellenen takvim; 2026-2027: EK-2).
# Dini bayramlar Diyanet takvimine göredir.
ENTRIES = [
    # 2025-2026
    (K.DERS, date(2025, 9, 22), date(2026, 1, 9), "2025-2026 Güz yarıyılı"),
    (K.SINAV, date(2025, 11, 10), date(2025, 11, 18), "2025-2026 Güz ara sınav haftası"),
    (K.SINAV, date(2026, 1, 12), date(2026, 1, 23), "2025-2026 Güz yarıyıl sonu sınavları"),
    (K.SINAV, date(2026, 2, 2), date(2026, 2, 6), "2025-2026 Güz bütünleme sınavları"),
    (K.DERS, date(2026, 2, 16), date(2026, 6, 16), "2025-2026 Bahar yarıyılı"),
    (K.SINAV, date(2026, 4, 6), date(2026, 4, 14), "2025-2026 Bahar ara sınav haftası"),
    (K.SINAV, date(2026, 6, 17), date(2026, 6, 30), "2025-2026 Bahar yarıyıl sonu sınavları"),
    (K.SINAV, date(2026, 7, 8), date(2026, 7, 14), "2025-2026 Bahar bütünleme sınavları"),
    (K.ARIFE, date(2026, 3, 19), date(2026, 3, 19), "Ramazan Bayramı arifesi"),
    (K.TATIL, date(2026, 3, 20), date(2026, 3, 22), "Ramazan Bayramı"),
    (K.ARIFE, date(2026, 5, 26), date(2026, 5, 26), "Kurban Bayramı arifesi"),
    (K.TATIL, date(2026, 5, 27), date(2026, 5, 30), "Kurban Bayramı"),
    # 2026-2027
    (K.DERS, date(2026, 9, 14), date(2027, 1, 3), "2026-2027 Güz yarıyılı"),
    (K.SINAV, date(2026, 10, 31), date(2026, 11, 8), "2026-2027 Güz ara sınav haftası"),
    (K.SINAV, date(2027, 1, 4), date(2027, 1, 15), "2026-2027 Güz yarıyıl sonu sınavları"),
    (K.SINAV, date(2027, 1, 25), date(2027, 1, 29), "2026-2027 Güz bütünleme sınavları"),
    (K.DERS, date(2027, 2, 8), date(2027, 6, 9), "2026-2027 Bahar yarıyılı"),
    (K.SINAV, date(2027, 4, 5), date(2027, 4, 13), "2026-2027 Bahar ara sınav haftası"),
    (K.SINAV, date(2027, 6, 10), date(2027, 6, 18), "2026-2027 Bahar yarıyıl sonu sınavları"),
    (K.SINAV, date(2027, 6, 28), date(2027, 7, 2), "2026-2027 Bahar bütünleme sınavları"),
    (K.ARIFE, date(2027, 3, 8), date(2027, 3, 8), "Ramazan Bayramı arifesi"),
    (K.TATIL, date(2027, 3, 9), date(2027, 3, 11), "Ramazan Bayramı"),
    (K.ARIFE, date(2027, 5, 15), date(2027, 5, 15), "Kurban Bayramı arifesi"),
    (K.TATIL, date(2027, 5, 16), date(2027, 5, 19), "Kurban Bayramı"),
]

# İlk sürümde yanlış girilmiş tarihler: varsa veritabanından silinir.
STALE = [
    (K.DERS, date(2025, 9, 15), date(2026, 1, 2)),
    (K.SINAV, date(2026, 1, 5), date(2026, 1, 16)),
    (K.SINAV, date(2026, 1, 26), date(2026, 2, 1)),
    (K.DERS, date(2026, 2, 9), date(2026, 6, 9)),
    (K.SINAV, date(2026, 6, 10), date(2026, 6, 23)),
    (K.SINAV, date(2026, 7, 1), date(2026, 7, 7)),
]


SEEDED_KEY = "takvim_tohum"


def seed_calendar(db: Session) -> None:
    """Resmi takvimdeki kayıtlardan daha önce eklenmemiş olanları ekler, eski hatalı kayıtları siler.
    Komisyonun elle eklediği kayıtlara dokunmaz; komisyonun sildiği bir kaydı da yeniden eklemez."""
    for kind, start, end in STALE:
        db.execute(delete(CalendarEntry).where(
            CalendarEntry.kind == kind, CalendarEntry.start == start, CalendarEntry.end == end))
    key = lambda k, s, e: f"{k.value}|{s.isoformat()}|{e.isoformat()}"  # noqa: E731
    seeded = set(get_json(db, SEEDED_KEY, []))
    existing = {(e.kind, e.start, e.end) for e in db.scalars(select(CalendarEntry))}
    db.add_all(CalendarEntry(kind=k, start=s, end=e, label=label)
               for k, s, e, label in ENTRIES if (k, s, e) not in existing and key(k, s, e) not in seeded)
    set_json(db, SEEDED_KEY, sorted(seeded | {key(k, s, e) for k, s, e, _ in ENTRIES}))
    db.commit()


DEMO_PASSWORD = "demo1234"
DEMO_ACCOUNTS = [
    ("Demo öğrenci", "ogrenci@ogr.balikesir.edu.tr", "Deneme Öğrenci", Role.STUDENT, "202113709001"),
    ("Demo hoca", "hoca@balikesir.edu.tr", "Staj Komisyonu", Role.COMMISSION, None),
]


def seed_demo_users(db: Session) -> None:
    """DEMO_MODE açıkken demo hesaplarını doğrulanmış ve şifresi DEMO_PASSWORD olacak şekilde hazırlar."""
    for _, email, name, role, student_no in DEMO_ACCOUNTS:
        user = db.scalar(select(User).where(User.email == email))
        if user is None:
            user = User(email=email, full_name=name, role=role, student_no=student_no, password_hash="")
            db.add(user)
        user.password_hash = hash_password(DEMO_PASSWORD)
        user.role, user.email_verified, user.verify_token = role, True, None
    db.commit()


STUDENT_NO_RE = re.compile(r"^\d{9,12}$")


def number_in_email(email: str) -> str | None:
    """202313709074@ogr.balikesir.edu.tr -> "202313709074"; adı olan adreslerde None."""
    local = email.split("@")[0]
    return local if STUDENT_NO_RE.match(local) else None


def sync_student_numbers(db: Session) -> None:
    """Eski kayıtlarda elle yazılmış numara, okul e-postasındaki numarayla değiştirilir (adı olan adreslere dokunulmaz)."""
    for user in db.scalars(select(User).where(User.role == Role.STUDENT)):
        number = number_in_email(user.email)
        if number and user.student_no != number:
            user.student_no = number
    db.commit()
