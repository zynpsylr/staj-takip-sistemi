"""Deneme kayıtları için birbirinden ayırt edilen örnek belgeler üretir (gerçek imza veya kaşe içermez)."""

import io
from datetime import date, timedelta
from pathlib import Path

from pypdf import PdfReader, PdfWriter
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

_font = Path(__file__).resolve().parents[1] / "assets" / "fonts" / "LiberationSans-Regular.ttf"
pdfmetrics.registerFont(TTFont("Ornek", str(_font)))

BLUE, RED = (0.1, 0.2, 0.65), (0.7, 0.1, 0.1)


def _stamp(data: bytes, x: float, y: float, lines: tuple[str, str], color, scale: float) -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(595.3, 841.9))
    c.translate(x, y)
    c.rotate(4)
    c.scale(scale, scale)
    c.setStrokeColorRGB(*color)
    c.setFillColorRGB(*color)
    c.setLineWidth(2)
    c.roundRect(-68, -22, 136, 44, 5)
    c.setFont("Ornek", 12)
    c.drawCentredString(0, 4, lines[0])
    c.drawCentredString(0, -12, lines[1])
    c.save()
    writer = PdfWriter(clone_from=io.BytesIO(data))
    writer.pages[0].merge_page(PdfReader(buf).pages[0])
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def company_signed(form: bytes) -> bytes:
    """Doldurulmuş EK-1 + işyerinin imza/kaşe kutusunda örnek damga."""
    return _stamp(form, 497, 375, ("ÖRNEK İŞYERİ", "İMZA / KAŞE"), BLUE, 0.74)


def commission_signed(signed_form: bytes) -> bytes:
    """İşyerinin imzaladığı form + komisyonun onay kutusunda örnek damga."""
    return _stamp(signed_form, 475, 197, ("ÖRNEK KOMİSYON", "İMZASI"), RED, 0.95)


WORK = [
    "Ekiple tanıştım, geliştirme ortamını (Git, Python, Node.js) kurdum.",
    "Stok takip projesinin kodunu inceledim, kurulum notlarını çıkardım.",
    "PostgreSQL tablolarını inceledim, ürün ve depo ilişkisini çizdim.",
    "Ürün listeleme ucunu FastAPI ile yazdım, filtre ekledim.",
    "Ürün ekleme formunu React ile hazırladım.",
    "Form doğrulamalarını yazdım, hatalı girişlere uyarı ekledim.",
    "Depo hareketleri için yeni tablo ve göç dosyası oluşturdum.",
    "Giriş ve çıkış hareketlerini kaydeden ucu yazdım.",
    "Hareket ucu için pytest ile birim testleri yazdım.",
    "Kod incelemesinden gelen düzeltmeleri yaptım.",
    "Stok azaldığında uyarı gösteren bileşeni geliştirdim.",
    "Yavaş çalışan stok sorgusuna indeks ekledim, süresini ölçtüm.",
    "Aylık hareket raporunun sorgusunu hazırladım.",
    "Raporu Excel olarak indirme özelliğini ekledim.",
    "Kullanıcı rollerini ve sayfa yetkilerini inceledim.",
    "Depo sorumlusu rolünü ekledim, yetki testlerini yazdım.",
    "Uygulamayı Docker ile test sunucusuna kurdum.",
    "Kullanıcı denemesinde çıkan üç hatayı düzelttim.",
    "Kurulum ve kullanım belgesini yazdım.",
    "Projeyi ekibe sundum, kodu teslim ettim.",
]


def workdays(start: date, count: int) -> list[date]:
    days, d = [], start
    while len(days) < count:
        if d.weekday() < 5 and (d.month, d.day) not in ((7, 15), (8, 30)):
            days.append(d)
        d += timedelta(days=1)
    return days


def transkript(name: str, student_no: str) -> bytes:
    """Dönem içi stajın istediği belgenin yerini tutan örnek sayfa; not ya da ders içermez."""
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    c.setFont("Ornek", 22)
    c.drawCentredString(297, 560, "TRANSKRİPT")
    c.setFont("Ornek", 12)
    for i, line in enumerate((name, student_no, "ÖRNEK BELGE")):
        c.drawCentredString(297, 510 - 22 * i, line)
    c.save()
    return buf.getvalue()


def defter(name: str, student_no: str, company: str, start: date, days: list[date] | None = None) -> bytes:
    """20 iş gününün kaydını içeren örnek staj defteri. days verilmezse hafta içi günler kullanılır."""
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    days = days or workdays(start, len(WORK))
    c.setFont("Ornek", 22)
    c.drawCentredString(297, 560, "STAJ DEFTERİ")
    c.setFont("Ornek", 12)
    for i, line in enumerate((name, student_no, company, f"{days[0]:%d.%m.%Y} - {days[-1]:%d.%m.%Y}", "ÖRNEK BELGE")):
        c.drawCentredString(297, 510 - 22 * i, line)
    c.showPage()
    for i, (day, work) in enumerate(zip(days, WORK)):
        y = 770 - 140 * (i % 5)
        c.setFont("Ornek", 12)
        c.drawString(60, y, f"{i + 1}. gün    {day:%d.%m.%Y}")
        c.line(60, y - 6, 535, y - 6)
        c.setFont("Ornek", 11)
        c.drawString(60, y - 28, work)
        if i % 5 == 4:
            c.showPage()
    c.save()
    return buf.getvalue()
