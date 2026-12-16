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

# Resmi PDF'lerde (form sözlüğü olmayan) metin kutusu annotasyonları var. Konumları bu
# kutulardan okunur; kutular çıktıdan kaldırılır, metin sayfanın üstüne yazılır.
EK1_MAP = {
    "fill_2": "tc", "fill_4": "name", "fill_5": "birth", "fill_3": "previous", "fill_6": "student_no",
    "EPosta Adresi Telefon No": "contact", "fill_8": "company_name", "fill_9": "abroad", "fill_10": "company_field",
    "fill_11": "start", "Telefon No": "company_phone", "fill_13": "end", "Faks No": "company_fax",
    "EPosta Adresi": "company_email", "fill_15": "kind_days", "fill_17": "staff", "fill_18": "saturday",
    "fill_19": "engineers", "fill_20": "paid", "fill_21": "sup_name", "fill_22": "sup_title",
    "EPosta adresi": "sup_email", "Telefon No_2": "sup_phone",
}
EK1A_MAP = {
    "fill_8": "tc", "fill_10": "name", "fill_11": "birth", "fill_9": "previous", "fill_12": "student_no",
    "EPosta Adresi Telefon No": "contact", "fill_14": "company_name", "fill_15": "abroad", "fill_16": "company_field",
    "fill_17": "start", "Telefon No": "company_phone", "fill_19": "end", "Faks No": "company_fax",
    "EPosta Adresi": "company_email", "fill_21": "kind_days", "fill_23": "staff", "fill_24": "saturday",
    "fill_25": "engineers", "fill_26": "paid", "fill_27": "sup_name", "fill_28": "sup_title",
    "EPosta adresi": "sup_email", "Telefon No_2": "sup_phone",
    # Dönem içi staj günleri (Pzt..Cmt)
    "Check Box21": "wd0", "Check Box20": "wd1", "Check Box22": "wd2", "Check Box23": "wd3",
    "Check Box24": "wd4", "Check Box25": "wd5",
}
EK2_MAP = {
    "fill_3": "name", "TC Kimlik No": "tc", "fill_5": "birth", "fill_6": "student_no", "Bölüm": "department",
    "Telefon ve EPosta": "contact", "fill_9": "tax_no", "Vergi Dairesi": "tax_office", "fill_11": "company_name",
    "fill_12": "staff", "TelFax": "company_phone", "Adres": "company_address", "fill_15": "bank",
    "İBAN": "iban", "TL Rakamla": "wage", "Tarih32_af_date": "start", "Tarih33_af_date": "end",
    "fill_2": "days", "fill_24": "name",
    # Girişteki "…/…/20… - …/…/20…" boşlukları
    "Text1": "start_d", "Text2": "start_m", "Text3": "start_y", "Text111": "end_d", "Text222": "end_m",
    "Text333": "end_y",
}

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
        "department": app.department, "previous": previous,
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


def _fill(template: Path, mapping: dict[str, str], vals: dict[str, str]) -> bytes:
    out = PdfWriter(clone_from=str(template))
    page = out.pages[0]
    w, h = float(page.mediabox.width), float(page.mediabox.height)
    annots = page.get("/Annots")
    annots = annots.get_object() if annots else []
    boxes, keep = {}, []
    for ref in annots:
        a = ref.get_object()
        if a.get("/Subtype") == "/Widget":
            boxes[str(a.get("/T"))] = [float(v) for v in a["/Rect"]]
        else:
            keep.append(ref)
    page[NameObject("/Annots")] = ArrayObject(keep)

    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(w, h))
    c.setFillColorRGB(0, 0, 0.55)  # el yazısından ayrılsın diye koyu mavi
    for name, key in mapping.items():
        if name in boxes:
            _write(c, vals.get(key, ""), boxes[name], center=key in CENTERED)
    c.save()
    buf.seek(0)
    page.merge_page(PdfReader(buf).pages[0])
    data = io.BytesIO()
    out.write(data)
    return data.getvalue()


def template_path(kind: str) -> Path:
    return ASSETS / "forms" / f"{kind}.pdf"


def fill_ek1(app: Application, previous: str) -> bytes:
    """Yaz stajında EK-1, dönem içinde EK-1A (staj günleri işaretli)."""
    yaz = app.kind == InternshipKind.YAZ
    return _fill(template_path("ek1" if yaz else "ek1a"), EK1_MAP if yaz else EK1A_MAP, _values(app, previous))


def fill_ek2(app: Application) -> bytes:
    return _fill(template_path("ek2"), EK2_MAP, _values(app, ""))
