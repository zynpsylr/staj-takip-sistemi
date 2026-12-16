"""Staj bürosuna gönderilen EK-3 Excel dosyasının üretimi.

Sütunlar Mühendislik Fakültesi'nin "MF_Staj ve Staj Ücretlerine İşsizlik Fonu Katkı Listesi"
(EK-3) şablonuyla aynı sıradadır. İşletme sütunları yalnızca ücretli stajda zorunludur.
"""

import io
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font

EK3_COLUMNS = [
    "Sıra No", "Adı Soyadı", "T.C. Kimlik No", "Bölümü", "Öğrenci Numarası", "Öğrenci Cep Tel No.",
    "Doğum Tarihi (gün-ay-yıl)", "Cumartesi Günü Dahil - Değil", "Staj Başlangıç Tarihi",
    "Staj Bitiş Tarihi", "Staj Gün Sayısı", "e-posta adresi", "Stajın Adı",
    "Staj Yaptığı İşletme Adı", "İşletme Adresi", "İşletmede Çalışan Personel Sayısı",
    "İşletmedeki İlgili Kişi Tel", "İşletme Vergi Numarası", "İşletme Vergi Dairesi",
    "Banka Adı", "İBAN Numarası",
]


def ek3_row(i: int, a) -> list:
    staj_adi = "Dönem İçi Zorunlu Staj" if a.kind.value == "donem_ici" else "Zorunlu Yaz Stajı"
    return [
        i, a.full_name, a.tc_no, a.department, a.student_no, a.phone, a.birth_date.strftime("%d-%m-%Y"),
        "Dahil" if a.saturday_included else "Değil", a.start_date.strftime("%d.%m.%Y"),
        a.end_date.strftime("%d.%m.%Y"), a.work_days, a.email, f"{staj_adi} ({a.internship_no}. staj)",
        a.company_name, a.company_address, a.company_staff_count, a.company_contact_phone,
        a.tax_no if a.paid else "", a.tax_office if a.paid else "", a.bank_name if a.paid else "",
        a.iban if a.paid else "",
    ]


def write_ek3(applications: list, path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(ek3_bytes(applications))
    return path


def ek3_bytes(applications: list) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "page 1"
    ws.append(EK3_COLUMNS)
    for cell in ws[1]:
        cell.font = Font(bold=True)
        cell.alignment = Alignment(wrap_text=True, vertical="top")
    for i, a in enumerate(applications, start=1):
        ws.append(ek3_row(i, a))
    for col in ws.columns:
        ws.column_dimensions[col[0].column_letter].width = 18
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
