"""Akademik takvimin üniversitenin sayfasından otomatik alınması."""

from datetime import date

import pytest
from sqlalchemy import select

from app.db import SessionLocal
from app.models import CalendarEntry, CalendarKind as K, Notification
from app.seed import ENTRIES
from app.services import calendar_import as ci
from app.services.rag import KAYNAK_DIR

PDF_2627 = (KAYNAK_DIR / "akademik_takvim_2026-2027.pdf").read_bytes()
PAGE = """<ul><li><a href="https://baunwebapi.balikesir.edu.tr/uploads/1787731251412.pdf">
2026-2027 Eğitim-Öğretim Yılı Akademik Takvimi</a></li>
<li><a href="https://baunwebapi.balikesir.edu.tr/uploads/1.pdf"><img></a></li>
<li><a href="https://baunwebapi.balikesir.edu.tr/uploads/1756475840822.pdf">2025-2026 Eğitim-Öğretim Yılı Akademik Takvimi</a>
(29.08.2025 Tarihli Senato Kararı)</li></ul>"""


def seed_of(year: int) -> set:
    return {(k, s, e) for k, s, e, _ in ENTRIES if date(year, 9, 1) <= s <= date(year + 1, 8, 31)}


def test_resmi_pdf_dogru_okunur():
    items = ci.parse_pdf_pages(ci.read_pdf(PDF_2627), "2026-2027")
    assert {(i.kind, i.start, i.end) for i in items} == seed_of(2026)


def test_sayfadaki_baglantilar():
    links = ci.parse_links(PAGE)
    assert [x["year"] for x in links] == ["2026-2027", "2025-2026"]
    assert links[0]["url"].endswith("1787731251412.pdf")


def entries(db, year):
    return {(e.kind, e.start, e.end) for e in db.scalars(select(CalendarEntry))
            if date(year, 9, 1) <= e.start <= date(year + 1, 8, 31)}


def notes(db):
    return [n.message for n in db.scalars(select(Notification))]


@pytest.fixture
def db(client):
    from conftest import login
    login(client, "hoca@balikesir.edu.tr")
    with SessionLocal() as s:
        yield s


def fake(pdfs: dict[str, bytes]):
    def fetch(url):
        return PAGE.encode() if url == ci.PAGE_URL else pdfs[url]
    return fetch


URL_2627 = "https://baunwebapi.balikesir.edu.tr/uploads/1787731251412.pdf"
URL_2526 = "https://baunwebapi.balikesir.edu.tr/uploads/1756475840822.pdf"


def test_ayni_takvim_degisiklik_yapmaz(db, monkeypatch):
    before = entries(db, 2026)
    state = ci.sync(db, fake({URL_2627: PDF_2627, URL_2526: b"eski"}), today=date(2026, 12, 27))
    assert state["years"]["2026-2027"]["ok"] and entries(db, 2026) == before and notes(db) == []
    # Geçen yıl istenmez (yalnızca içinde bulunulan ve sonraki yıl)
    assert "2025-2026" not in state["years"]
    assert ci.get_json(db, ci.LINKS_KEY, [])[0]["year"] == "2026-2027"


def test_okunamayan_takvim_tarihleri_degistirmez(db, monkeypatch):
    before = entries(db, 2026)
    monkeypatch.setattr(ci, "read_pdf", lambda data: ["Tıp Fakültesi\n14 Eylül 2026 Güz"])
    ci.sync(db, fake({URL_2627: b"bozuk"}), today=date(2026, 12, 27))
    assert entries(db, 2026) == before
    assert len(notes(db)) == 1 and "okunamadı" in notes(db)[0] and "değiştirilmedi" in notes(db)[0]
    ci.sync(db, fake({URL_2627: b"bozuk"}), today=date(2026, 12, 28))  # aynı dosya: ikinci bildirim yok
    assert len(notes(db)) == 1


def test_tutarsiz_takvim_reddedilir():
    pages = ci.read_pdf(PDF_2627)
    broken = [p.replace("28 Haziran - 02 Temmuz 2027", "28 Haziran - 02 Temmuz 2026") for p in pages]
    with pytest.raises(ci.ImportError_):
        ci.parse_pdf_pages(broken, "2026-2027")
    swapped = [p.replace("04 - 15 Ocak 2027 YarıyılSonu", "04 - 15 Ekim 2026 YarıyılSonu") for p in pages]
    with pytest.raises(ci.ImportError_):
        ci.parse_pdf_pages(swapped, "2026-2027")


def test_guncellenen_takvim_uygulanir_ve_hocaya_bildirilir(db, monkeypatch):
    pages = ci.read_pdf(PDF_2627)
    revised = [p.replace("28 Haziran - 02 Temmuz 2027 Bütünleme", "05 - 09 Temmuz 2027 Bütünleme") for p in pages]
    monkeypatch.setattr(ci, "read_pdf", lambda data: revised if data == b"v2" else pages)
    ci.sync(db, fake({URL_2627: PDF_2627}), today=date(2026, 12, 27))
    ci.sync(db, fake({URL_2627: b"v2"}), today=date(2027, 1, 5))
    got = entries(db, 2026)
    assert (K.SINAV, date(2027, 7, 5), date(2027, 7, 9)) in got
    assert (K.SINAV, date(2027, 6, 28), date(2027, 7, 2)) not in got
    assert any("güncellendi" in n for n in notes(db))


def test_yeni_yil_eklenir(db, monkeypatch):
    shifted = [p.replace("2027", "2028").replace("2026", "2027") for p in ci.read_pdf(PDF_2627)]
    page = PAGE.replace("2026-2027 Eğitim", "2027-2028 Eğitim")
    monkeypatch.setattr(ci, "read_pdf", lambda data: shifted)
    fetch = lambda url: page.encode() if url == ci.PAGE_URL else b"x"  # noqa: E731
    # Bayram tarihleri her yıl kaydığından bu sahte yılda Kurban/Ramazan aynı günlere düşer; yine de okunur
    ci.sync(db, fetch, today=date(2027, 9, 10))
    got = entries(db, 2027)
    assert (K.SINAV, date(2028, 1, 4), date(2028, 1, 15)) in got and len(got) == 12
    assert any("2027-2028 akademik takvimi sisteme eklendi" in n for n in notes(db))


def test_eski_bicimli_takvim_reddedilir():
    # 2018-2019 ve öncesinin biçimi farklı: ara sınav satırları yok, takvim kaydedilmez
    with pytest.raises(ci.ImportError_):
        ci.parse_pdf_pages(["Tüm Akademik Birimler\n17 Eylül 2018 - 04 Ocak 2019 GÜZ YARIYILI"], "2018-2019")
