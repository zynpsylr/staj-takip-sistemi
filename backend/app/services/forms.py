"""Resmi PDF formlarını (EK-1, EK-1A, EK-2) öğrencinin bilgileriyle doldurur.

Formlar doldurulabilir alan içermediği için metin, resmi sayfanın üzerine kendi
katmanı olarak yazılır. İmza, kaşe ve komisyon alanları boş bırakılır.
Koordinatlar sayfanın üstünden ölçülür (pt, A4: 595 x 842).
"""
from __future__ import annotations

import io
from datetime import date
from functools import lru_cache
from pathlib import Path

from pypdf import PdfReader, PdfWriter
from pypdf.generic import ArrayObject, NameObject
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

from ..models import Application, InternshipKind

ASSETS = Path(__file__).resolve().parent.parent / "assets"
FONT = "LiberationSans"

PAGE_H = 841.89  # A4

# EK-1 (KDYS.FR.0400, 10.11.2025) ve EK-1A (KDYS.FR.0398) fakültenin yayımladığı Word
# dosyalarından PDF'e çevrildi. Kutular sayfanın üstünden ölçüldü: (alan, x0, üst, x1, alt).
_EK1_TOP = [
    ("department_short", 43, 125, 151, 137),
    ("tc", 156, 183, 283, 211), ("student_no", 410, 183, 561, 211), ("name", 156, 211, 283, 234),
    ("previous", 410, 211, 561, 234), ("birth", 156, 234, 283, 258), ("contact", 410, 234, 561, 258),
    ("company_name", 128, 270, 254, 305), ("abroad", 424, 270, 554, 305), ("company_sgk", 128, 305, 254, 329),
    ("start", 424, 305, 554, 329), ("company_field", 128, 329, 254, 343), ("end", 424, 329, 554, 343),
    ("company_phone", 128, 343, 254, 357), ("saturday", 424, 343, 554, 357), ("company_fax", 128, 357, 254, 371),
    ("kind_days", 424, 357, 554, 386), ("company_email", 128, 371, 254, 386), ("staff", 128, 386, 254, 400),
    ("paid", 424, 386, 554, 400), ("engineers", 128, 400, 554, 423),
    ("sup_name", 108, 438, 378, 452), ("sup_title", 108, 452, 378, 466), ("sup_email", 108, 466, 378, 480),
    ("sup_phone", 108, 480, 378, 495),
]
_EK1A_DAYS = [(f"wd{i}", x0, 522, x1, 534) for i, (x0, x1) in
              enumerate([(40, 123), (123, 210), (210, 294), (294, 382), (382, 469), (469, 554)])]


def _from_top(rows):
    return [(k, [x0, PAGE_H - bottom, x1, PAGE_H - top]) for k, x0, top, x1, bottom in rows]


# EK-2 (KDYS.FR.0298 Rev. 01, 11.02.2026) PDF'inde kutular hazır: adlarından eşlenir.
EK2_MAP = {
    "fill_2": "name", "TC Kimlik No": "tc", "fill_4": "birth", "fill_5": "student_no", "Bölüm": "department",
    "Telefon ve EPosta": "contact", "fill_8": "tax_no", "fill_9": "company_sgk", "Vergi Dairesi": "tax_office",
    "fill_11": "company_name", "fill_12": "staff", "TelFax": "company_phone", "Adres": "company_address",
    "fill_15": "bank", "İBAN": "iban_no_tr", "TL Rakamla": "wage", "Tarih32_af_date": "start",
    "Tarih33_af_date": "end", "fill_1": "days", "fill_24": "name",
    # Girişteki "…/…/20… - …/…/20…" boşlukları
    "Text1": "start_d", "Text2": "start_m", "Text3": "start_y", "Text111": "end_d", "Text222": "end_m",
    "Text333": "end_y",
}
COVER = {"department_short"}  # altındaki noktalı çizgi beyazla örtülür


CENTERED = {f"wd{i}" for i in range(6)} | {f"{p}_{q}" for p in ("start", "end") for q in "dmy"}


@lru_cache
def _font() -> str:
    pdfmetrics.registerFont(TTFont(FONT, str(ASSETS / "fonts" / "LiberationSans-Regular.ttf")))
    return FONT


def _d(v: date | None) -> str:
    return v.strftime("%d.%m.%Y") if v else ""


def _eh(v: bool | None) -> str:
    return "E" if v else "H"


def _days(v: float) -> str:
    return str(int(v)) if float(v).is_integer() else str(v).replace(".", ",")


def _values(app: Application, previous: str) -> dict[str, str]:
    yaz = app.kind == InternshipKind.YAZ
    return {
        "tc": app.tc_no, "name": app.full_name, "birth": _d(app.birth_date), "student_no": app.student_no,
        "department": app.department, "previous": app.previous_internships or "",
        "contact": f"{app.email} / {app.phone}",
        "company_name": app.company_name, "company_field": app.company_field or "",
        "company_phone": app.company_contact_phone or "", "company_fax": app.company_fax or "",
        "company_email": app.company_email or "", "staff": str(app.company_staff_count or ""),
        "engineers": app.engineer_info or "", "company_address": app.company_address or "",
        "abroad": _eh(app.abroad), "start": _d(app.start_date), "end": _d(app.end_date),
        "kind_days": f"Zorunlu staj ({'yaz' if yaz else 'dönem içi'}) / {_days(app.work_days)} iş günü",
        "days": f"{_days(app.work_days)} iş günü",
        "saturday": _eh(app.saturday_included), "paid": _eh(app.paid),
        "sup_name": app.supervisor_name or "", "sup_title": app.supervisor_title or "",
        "sup_email": app.supervisor_email or "", "sup_phone": app.supervisor_phone or "",
        "tax_no": app.tax_no or "", "tax_office": app.tax_office or "", "bank": app.bank_name or "",
        "iban": app.iban or "", "wage": app.wage or "",
        "iban_no_tr": (app.iban or "").replace(" ", "").upper().removeprefix("TR"),
        "department_short": app.department.removesuffix(" Mühendisliği") if app.department else "",
        "company_sgk": app.company_sgk_no or "",
        "start_d": f"{app.start_date:%d}" if app.start_date else "", "start_m": f"{app.start_date:%m}" if app.start_date else "",
        "start_y": f"{app.start_date:%y}" if app.start_date else "", "end_d": f"{app.end_date:%d}" if app.end_date else "",
        "end_m": f"{app.end_date:%m}" if app.end_date else "", "end_y": f"{app.end_date:%y}" if app.end_date else "",
        **{f"wd{i}": ("X" if i in (app.weekdays or []) else "") for i in range(6)},
    }


def _write(c: canvas.Canvas, text: str, rect: list[float], center: bool = False) -> None:
    if not text:
        return
    font = _font()
    x0, y0, x1, y1 = rect
    width, height = x1 - x0 - 4, y1 - y0
    size = min(9.0, height - 3)
    while size > 6 and pdfmetrics.stringWidth(text, font, size) > width:
        size -= 0.5
    if pdfmetrics.stringWidth(text, font, size) > width:  # sığmıyorsa iki satıra böl
        words, line1 = text.split(), ""
        while words and pdfmetrics.stringWidth(f"{line1} {words[0]}".strip(), font, size) <= width:
            line1 = f"{line1} {words.pop(0)}".strip()
        c.setFont(font, size)
        c.drawString(x0 + 2, y0 + height / 2 + 1, line1)
        c.drawString(x0 + 2, y0 + height / 2 - size, " ".join(words))
        return
    c.setFont(font, size)
    baseline = y0 + (height - size) / 2 + 1.5
    if center:
        c.drawCentredString((x0 + x1) / 2, baseline, text)
    else:
        c.drawString(x0 + 2, baseline, text)


def _widgets(template: Path) -> dict[str, list[float]]:
    page = PdfReader(str(template)).pages[0]
    annots = page.get("/Annots")
    annots = annots.get_object() if annots else []
    return {str(a.get_object().get("/T")): [float(v) for v in a.get_object()["/Rect"]]
            for a in annots if a.get_object().get("/Subtype") == "/Widget"}


@lru_cache
def boxes(kind: str) -> tuple[tuple[str, tuple[float, ...]], ...]:
    """Formdaki doldurulacak kutular: (alan, (x0, y0, x1, y1)) — PDF koordinatı, sol alt köşe."""
    if kind == "ek1":
        rows = _from_top(_EK1_TOP)
    elif kind == "ek1a":
        rows = _from_top(_EK1_TOP + _EK1A_DAYS)
    elif kind == "ek2":
        w = _widgets(template_path("ek2"))
        rows = [(key, w[name]) for name, key in EK2_MAP.items() if name in w]
    else:
        raise KeyError(kind)
    return tuple((k, tuple(round(v, 1) for v in r)) for k, r in rows)


# Only the web editing preview uses these boxes; official PDF rendering is untouched.
_EK1_PREVIEW_HEADER = [
    ("preview_document_no", 471.5, 16, 552, 28),
    ("preview_publication_date", 471.5, 31, 552, 42),
    ("preview_revision_date", 471.5, 42.5, 552, 53),
    ("preview_revision_no", 471.5, 55, 552, 66),
    ("preview_page_no", 471.5, 74, 552, 85.5),
]


LAYOUT_KINDS = ("ek1", "ek1a", "ek2")


def layout(kind: str) -> dict:
    rows = list(boxes(kind))
    if kind == "ek1":
        rows.extend(_from_top(_EK1_PREVIEW_HEADER))
    return {"width": 595.3, "height": PAGE_H,
            "fields": [{"key": k, "rect": list(r)} for k, r in rows]}


def _fill(kind: str, vals: dict[str, str]) -> bytes:
    out = PdfWriter(clone_from=str(template_path(kind)))
    page = out.pages[0]
    w, h = float(page.mediabox.width), float(page.mediabox.height)
    annots = page.get("/Annots")
    if annots:  # resmi PDF'teki boş form kutularını kaldır, yazı sayfanın üstüne basılır
        keep = [ref for ref in annots.get_object() if ref.get_object().get("/Subtype") != "/Widget"]
        page[NameObject("/Annots")] = ArrayObject(keep)

    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(w, h))
    for key, rect in boxes(kind):
        text = vals.get(key, "")
        if key in COVER and text:
            c.setFillColorRGB(1, 1, 1)
            c.rect(rect[0], rect[1], rect[2] - rect[0], rect[3] - rect[1], stroke=0, fill=1)
        c.setFillColorRGB(0, 0, 0.55)  # el yazısından ayrılsın diye koyu mavi
        _write(c, text, list(rect), center=key in CENTERED)
    c.save()
    buf.seek(0)
    page.merge_page(PdfReader(buf).pages[0])
    data = io.BytesIO()
    out.write(data)
    return data.getvalue()


def template_path(kind: str) -> Path:
    return ASSETS / "forms" / f"{kind}.pdf"


def fill_ek1(app: Application, previous: str) -> bytes:
    """Yaz/ara dönem stajında EK-1 (KDYS.FR.0400), dönem içinde EK-1A (KDYS.FR.0398, staj günleri işaretli)."""
    return _fill("ek1" if app.kind == InternshipKind.YAZ else "ek1a", _values(app, previous))


def fill_ek2(app: Application) -> bytes:
    return _fill("ek2", _values(app, ""))
