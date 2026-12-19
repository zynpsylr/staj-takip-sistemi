from datetime import date
from types import SimpleNamespace

from app.models import CalendarKind as K
from app.services import calendar as cal
from app.services.checks import application_window, run_rule_checks, valid_iban, valid_mobile, valid_tc

P = [
    cal.Period(K.SINAV, date(2026, 7, 1), date(2026, 7, 7), "Bahar bütünleme"),
    cal.Period(K.ARIFE, date(2026, 5, 26), date(2026, 5, 26), "Kurban arifesi"),
    cal.Period(K.TATIL, date(2026, 5, 27), date(2026, 5, 30), "Kurban Bayramı"),
]


def test_twenty_days_without_holiday():
    # 3 Ağustos 2026 Pazartesi; 20 iş günü = 4 hafta, 28 Ağustos Cuma biter (30 Ağustos pazar).
    assert cal.compute_end_date(date(2026, 8, 3), 20, P) == date(2026, 8, 28)


def test_holiday_pushes_end_date_to_next_week():
    # 13 Temmuz Pazartesi; 15 Temmuz tatil sayılmaz, bitiş 1 gün kayar: 7 Ağustos yerine 10 Ağustos.
    assert cal.compute_end_date(date(2026, 7, 13), 20, P) == date(2026, 8, 10)


def test_arife_counts_half_day():
    # 25 Mayıs Pzt (1) + 26 arife (0.5) + 27-29 bayram (0) + 1 Haziran...
    assert cal.count_work_days(date(2026, 5, 25), date(2026, 5, 29), P) == 1.5


def test_saturday_included():
    assert cal.compute_end_date(date(2026, 8, 3), 6, P, saturday=True) == date(2026, 8, 8)


def test_donem_ici_weekdays():
    # Yalnızca Pzt, Çar, Cum: 9 gün = 3 hafta.
    assert cal.compute_end_date(date(2026, 3, 2), 9, P, weekdays=[0, 2, 4]) == date(2026, 3, 20)


def test_donem_ici_selected_weekend_still_respects_saturday_and_sunday():
    saturday, sunday = date(2026, 3, 7), date(2026, 3, 8)
    assert cal.day_value(saturday, P, False, [5, 6]) == 0
    assert cal.day_value(saturday, P, True, [5, 6]) == 1
    assert cal.day_value(saturday, P, True, [0, 2, 4]) == 0
    assert cal.day_value(sunday, P, True, [5, 6]) == 0


def test_earliest_summer_start_after_makeup_exams():
    assert cal.earliest_summer_start(2026, P) == date(2026, 7, 13)


def test_validators():
    assert valid_tc("10000000146")
    assert not valid_tc("12345678901")
    assert valid_mobile("0532 123 45 67") and valid_mobile("+90 532 123 4567")
    assert not valid_mobile("0212 123 45 67")
    assert valid_iban("TR33 0006 1005 1978 6457 8413 26")
    assert not valid_iban("TR33 0006 1005 1978 6457 8413 27")


def test_application_window():
    assert application_window("yaz", date(2026, 6, 20), date(2026, 7, 13)) == []
    assert application_window("yaz", date(2026, 5, 20), date(2026, 6, 15))  # pencere dışı
    assert any("en az 15" in m for m in application_window("yaz", date(2026, 7, 5), date(2026, 7, 13)))


def make_app(**kw):
    base = dict(tc_no="10000000146", phone="05321234567", email="a@ogr.balikesir.edu.tr",
                start_date=date(2026, 7, 13), end_date=date(2026, 8, 10), work_days=20,
                saturday_included=False, weekdays=None, paid=False,
                tax_no=None, tax_office=None, bank_name=None, iban=None, birth_date=date(2003, 4, 5),
                company_address="Balıkesir", company_staff_count=40, company_contact_phone="02661234567",
                documents=[SimpleNamespace(kind=SimpleNamespace(value="ek2"), active=True)])
    base.update(kw)
    base["kind"] = SimpleNamespace(value=kw.get("kind_value", "yaz"))
    return SimpleNamespace(**base)


def by_no(results):
    return {r.no: r for r in results}


def test_rule_checks_clean_application():
    r = by_no(run_rule_checks(make_app(), P, date(2026, 6, 20), has_ek2=False))
    assert all(x.result == "ok" for x in r.values()), [x for x in r.values() if x.result != "ok"]


def test_rule_checks_flag_problems():
    app = make_app(start_date=date(2026, 7, 1), end_date=date(2026, 7, 20), work_days=10,
                   paid=True, iban="TR00", tc_no="123", documents=[])
    r = by_no(run_rule_checks(app, P, date(2026, 6, 20), has_ek2=False))
    for no in (4, 7, 8, 9, 10, 21, 23):
        assert r[no].result == "uyari", no
