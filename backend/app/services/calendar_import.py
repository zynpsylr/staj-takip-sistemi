"""Akademik takvimi Öğrenci İşleri Daire Başkanlığı'nın sayfasından otomatik alır.

Akış: oidb.balikesir.edu.tr/akademik-takvim sayfasındaki "YYYY-YYYY Eğitim-Öğretim Yılı Akademik Takvimi"
bağlantıları okunur; PDF'te Mühendislik Fakültesinin geçerli olduğu sayfadan dönem, ara sınav, yarıyıl sonu
ve bütünleme tarihleri, herhangi bir sayfadan da Ramazan ve Kurban bayramları çıkarılır.

Güvenlik: tarihler staj bitişini belirlediği için yalnızca bütün kontrollerden geçen takvim kaydedilir.
Okunamayan ya da şüpheli takvim mevcut tarihlere dokunmaz; komisyona bildirim gider.
"""

from __future__ import annotations

import hashlib
import html
import io
import logging
import re
import threading
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import CalendarEntry, CalendarKind as K, Notification, Role, User
from .app_settings import get_json, set_json

log = logging.getLogger(__name__)

PAGE_URL = "https://oidb.balikesir.edu.tr/akademik-takvim"
PDF_HOST = "https://baunwebapi.balikesir.edu.tr/uploads/"
STATE_KEY = "takvim_otomatik"
LINKS_KEY = "takvim_baglantilari"
CHECK_EVERY = timedelta(hours=24)

MONTHS = {"ocak": 1, "şubat": 2, "mart": 3, "nisan": 4, "mayıs": 5, "haziran": 6, "temmuz": 7,
          "ağustos": 8, "eylül": 9, "ekim": 10, "kasım": 11, "aralık": 12}


class ImportError_(Exception):
    """Takvim güvenle okunamadı; mesaj komisyona gösterilir."""


@dataclass(frozen=True)
class Item:
    kind: K
    start: date
    end: date
    label: str


# ---------------------------------------------------------------- sayfadaki bağlantılar

LINK_RE = re.compile(r'<a[^>]+href="(https://baunwebapi\.balikesir\.edu\.tr/uploads/\d+\.pdf)"[^>]*>(.*?)</a>', re.S)
TITLE_RE = re.compile(r"(\d{4})\s*[-–]\s*(\d{4})\s+Eğitim\s*-?\s*Öğretim\s+Yılı\s+Akademik\s+Takvimi", re.I)


def parse_links(page: str) -> list[dict]:
    """[{year: "2026-2027", url, note}] sayfadaki sırayla; aynı yılın ilk bağlantısı alınır."""
    out: dict[str, dict] = {}
    for url, inner in LINK_RE.findall(page):
        text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html.unescape(inner))).strip()
        m = TITLE_RE.search(text)
        if not m or int(m.group(2)) != int(m.group(1)) + 1:
            continue
        year = f"{m.group(1)}-{m.group(2)}"
        out.setdefault(year, {"year": year, "url": url})
    return list(out.values())


# ---------------------------------------------------------------- PDF metni

def _fold(s: str) -> str:
    """Karşılaştırma için: boşluksuz, küçük harf; PDF'teki bozuk Türkçe karakterler düzeltilir."""
    s = s.replace("Ġ", "İ").replace("Ģ", "ş").replace("ĠĢ", "İş")
    s = s.replace("İ", "i").replace("I", "ı").lower()
    return re.sub(r"[^0-9a-zçğıöşü]", "", s)


MONTH_ALT = "|".join(MONTHS)
DAY = r"(\d{1,2})"
# "09 Eylül - 27 Aralık 2024", "30 Aralık 2024 – 10 Ocak 2025", "04 - 15 Ocak 2027", "06-14 Nisan 2026", "14Eylül2026-22Ocak2027"
RANGE_RE = re.compile(
    rf"^\s*{DAY}\s*(?:({MONTH_ALT})\s*(\d{{4}})?\s*)?[-–]\s*{DAY}\s*({MONTH_ALT})\s*(\d{{4}})\s*(.*)$", re.I)
SINGLE_RE = re.compile(rf"^\s*{DAY}\s*({MONTH_ALT})\s*(\d{{4}})\s*(.*)$", re.I)


def _lower_tr(s: str) -> str:
    return s.replace("İ", "i").replace("I", "ı").lower()


def date_lines(text: str) -> list[tuple[date, date, str]]:
    """Satır başında tarih aralığı ya da tek tarih olan satırlar: (başlangıç, bitiş, açıklama)."""
    out = []
    for raw in text.replace("Ġ", "İ").replace("Ģ", "ş").split("\n"):
        line = _lower_tr(re.sub(r"\s+", " ", raw))
        try:
            if m := RANGE_RE.match(line):
                d1, m1, y1, d2, m2, y2, rest = m.groups()
                end = date(int(y2), MONTHS[m2], int(d2))
                month1 = MONTHS[m1] if m1 else end.month
                year1 = int(y1) if y1 else (end.year if month1 <= end.month else end.year - 1)
                start = date(year1, month1, int(d1))
                out.append((start, end, rest))
            elif m := SINGLE_RE.match(line):
                d1, m1, y1, rest = m.groups()
                d = date(int(y1), MONTHS[m1], int(d1))
                out.append((d, d, rest))
        except ValueError:  # 31 Şubat gibi: satır yok sayılır, eksik kalırsa doğrulama yakalar
            continue
    return out


def engineering_page(pages: list[str]) -> str:
    """Mühendislik Fakültesinin geçerli olduğu sayfa (ya da Mühendisliği dışarıda bırakmayan "Tüm Akademik Birimler")."""
    named = [p for p in pages if "mühendislik" in _fold(p[:1500])]
    if len(named) == 1:
        return named[0]
    general = [p for p in pages if "tümakademikbirimler" in _fold(p[:600]) and "mühendislik" not in _fold(p[:600])]
    if not named and len(general) == 1:
        return general[0]
    raise ImportError_("Mühendislik Fakültesinin sayfası bulunamadı" if not named and not general
                       else "Mühendislik Fakültesi için birden çok sayfa var")


# Mühendislik sayfasındaki satırlar: (etiketteki anahtar, tür, ad)
SEMESTER_KEYS = [
    ("güzyarıyılı", K.DERS, "Güz yarıyılı"),
    ("baharyarıyılı", K.DERS, "Bahar yarıyılı"),
]


def parse_pdf_pages(pages: list[str], year: str) -> list[Item]:
    """PDF sayfalarından staj için gereken tarihler. Kontrollerden geçmezse ImportError_."""
    y1 = int(year[:4])
    page = engineering_page(pages)
    lines = date_lines(page)

    def pick(pred) -> list[tuple[date, date, str]]:
        return [x for x in lines if pred(_fold(x[2]))]

    # Dönemler: başlıkta "GÜZ YARIYILI" / "BAHAR YARIYILI" (ders kaydı vb. satırlar hariç)
    guz = pick(lambda t: t.startswith("güzyarıyılı") and "ders" not in t)
    bahar = pick(lambda t: t.startswith("baharyarıyılı") and "ders" not in t)
    ara = pick(lambda t: t.startswith("arasınav"))
    sonu = pick(lambda t: t.startswith("yarıyılsonusınav"))
    but = pick(lambda t: t.startswith("bütünlemesınav"))
    counts = {"güz yarıyılı": (guz, 1), "bahar yarıyılı": (bahar, 1), "ara sınav": (ara, 2),
              "yarıyıl sonu sınavları": (sonu, 2), "bütünleme sınavları": (but, 2)}
    for name, (found, want) in counts.items():
        if len(found) != want:
            raise ImportError_(f"{name}: {want} satır beklenirken {len(found)} bulundu")
    ara, sonu, but = sorted(ara), sorted(sonu), sorted(but)
    g, b = guz[0], bahar[0]
    items = [
        Item(K.DERS, g[0], g[1], f"{year} Güz yarıyılı"),
        Item(K.SINAV, ara[0][0], ara[0][1], f"{year} Güz ara sınav haftası"),
        Item(K.SINAV, sonu[0][0], sonu[0][1], f"{year} Güz yarıyıl sonu sınavları"),
        Item(K.SINAV, but[0][0], but[0][1], f"{year} Güz bütünleme sınavları"),
        Item(K.DERS, b[0], b[1], f"{year} Bahar yarıyılı"),
        Item(K.SINAV, ara[1][0], ara[1][1], f"{year} Bahar ara sınav haftası"),
        Item(K.SINAV, sonu[1][0], sonu[1][1], f"{year} Bahar yarıyıl sonu sınavları"),
        Item(K.SINAV, but[1][0], but[1][1], f"{year} Bahar bütünleme sınavları"),
    ]
    items += bayrams(pages, page, y1)
    validate(items, y1)
    return items


def bayrams(pages: list[str], main: str, y1: int) -> list[Item]:
    """Ramazan ve Kurban bayramı (BAÜN listesinde ilk gün arifedir). Önce Mühendislik sayfası, yoksa diğerleri."""
    window = (date(y1, 9, 1), date(y1 + 1, 9, 30))
    out = []
    for key, name in (("ramazanbayramı", "Ramazan Bayramı"), ("kurbanbayramı", "Kurban Bayramı")):
        found = None
        for p in [main] + [x for x in pages if x is not main]:
            hits = {(s, e) for s, e, t in date_lines(p) if _fold(t).startswith(key) and window[0] <= s <= window[1]}
            if len(hits) > 1:
                raise ImportError_(f"{name} için farklı tarihler var")
            if hits:
                found = hits.pop()
                break
        if not found:
            raise ImportError_(f"{name} tarihi bulunamadı")
        s, e = found
        if not 2 <= (e - s).days <= 4:
            raise ImportError_(f"{name} süresi beklenmedik: {s:%d.%m.%Y} – {e:%d.%m.%Y}")
        out.append(Item(K.ARIFE, s, s, f"{name} arifesi"))
        out.append(Item(K.TATIL, s + timedelta(days=1), e, name))
    return out


def validate(items: list[Item], y1: int) -> None:
    """Sıra, süre ve yıl kontrolleri: tutarsız takvim kaydedilmez."""
    start, end = date(y1, 9, 1), date(y1 + 1, 9, 30)
    for it in items:
        if not (start <= it.start <= it.end <= end):
            raise ImportError_(f"{it.label}: tarih öğretim yılının dışında ({it.start:%d.%m.%Y} – {it.end:%d.%m.%Y})")
    seq = [it for it in items if it.kind in (K.DERS, K.SINAV)]
    # Güz dönemi < güz ara < güz sonu < güz büt < bahar dönemi < bahar ara < bahar sonu < bahar büt
    guz, gara, gson, gbut, bahar, bara, bson, bbut = seq
    checks = [
        guz.start < gara.start <= gara.end < gson.start <= gson.end < gbut.start,
        gbut.end < bahar.start < bara.start <= bara.end < bson.start <= bson.end < bbut.start,
        gara.end <= guz.end and bara.end <= bahar.end,
        all(70 <= (s.end - s.start).days <= 160 for s in (guz, bahar)),
        all(2 <= (s.end - s.start).days <= 20 for s in (gara, gson, gbut, bara, bson, bbut)),
    ]
    if not all(checks):
        raise ImportError_("Tarihlerin sırası ya da süreleri tutarsız")


def read_pdf(data: bytes) -> list[str]:
    from pypdf import PdfReader
    return [p.extract_text() or "" for p in PdfReader(io.BytesIO(data)).pages]


# ---------------------------------------------------------------- veritabanına kayıt

def apply_year(db: Session, year: str, items: list[Item]) -> bool:
    """Yılın kayıtlarını otomatik okunanla eşitler. Değişiklik olduysa True."""
    y1 = int(year[:4])
    lo, hi = date(y1, 9, 1), date(y1 + 1, 9, 30)
    current = [e for e in db.scalars(select(CalendarEntry).where(CalendarEntry.start >= lo, CalendarEntry.start <= hi))
               if e.kind != K.TATIL or "bayram" in e.label.lower()]
    have = {(e.kind, e.start, e.end) for e in current}
    want = {(i.kind, i.start, i.end) for i in items}
    if have == want:
        return False
    for e in current:
        if (e.kind, e.start, e.end) not in want:
            db.delete(e)
    db.add_all(CalendarEntry(kind=i.kind, start=i.start, end=i.end, label=i.label)
               for i in items if (i.kind, i.start, i.end) not in have)
    return True


def notify(db: Session, message: str) -> None:
    for u in db.scalars(select(User).where(User.role == Role.COMMISSION)):
        db.add(Notification(user_id=u.id, message=message))


def sync(db: Session, fetch, today: date | None = None) -> dict:
    """Sayfayı okur, içinde bulunulan ve sonraki öğretim yılının takvimini alır.

    fetch(url) -> bytes. Dönen durum sözlüğü AppSetting'e de yazılır.
    """
    today = today or date.today()
    state = get_json(db, STATE_KEY, {})
    years = state.setdefault("years", {})
    page = fetch(PAGE_URL).decode("utf-8", "replace")
    links = parse_links(page)
    if not links:
        raise ImportError_("Takvim sayfasında akademik takvim bağlantısı bulunamadı")
    set_json(db, LINKS_KEY, links)
    current = today.year if today.month >= 9 else today.year - 1
    wanted = {f"{y}-{y + 1}" for y in (current, current + 1)}
    for link in links:
        year = link["year"]
        if year not in wanted:
            continue
        data = fetch(link["url"])
        digest = hashlib.sha256(data).hexdigest()
        known = years.get(year, {})
        if known.get("sha256") == digest and known.get("ok"):
            continue
        try:
            items = parse_pdf_pages(read_pdf(data), year)
        except ImportError_ as e:
            if known.get("sha256") != digest:  # aynı dosya için bildirim bir kez gider
                notify(db, f"{year} akademik takvimi otomatik okunamadı ({e}). Mevcut tarihler değiştirilmedi.")
            years[year] = {"url": link["url"], "sha256": digest, "ok": False, "error": str(e)}
            continue
        changed = apply_year(db, year, items)
        if changed and known:
            notify(db, f"{year} akademik takvimi güncellendi; sınav ve dönem tarihleri yeni takvime göre değişti.")
        elif changed:
            notify(db, f"{year} akademik takvimi sisteme eklendi.")
        years[year] = {"url": link["url"], "sha256": digest, "ok": True}
    state["checked_at"] = datetime.now(timezone.utc).isoformat()
    set_json(db, STATE_KEY, state)
    db.commit()
    return state


def http_fetch(url: str) -> bytes:
    import httpx
    r = httpx.get(url, timeout=30, follow_redirects=True, headers={"User-Agent": "staj-takip-sistemi"})
    r.raise_for_status()
    return r.content


def start_background(session_factory) -> None:
    """Açılışta ve her gün bir kez takvimi denetler; ağ hatası uygulamayı etkilemez."""
    stop = threading.Event()

    def loop():
        while not stop.is_set():
            try:
                with session_factory() as db:
                    sync(db, http_fetch)
            except Exception:
                log.warning("Akademik takvim otomatik denetlenemedi", exc_info=True)
            stop.wait(CHECK_EVERY.total_seconds())

    threading.Thread(target=loop, name="takvim", daemon=True).start()
