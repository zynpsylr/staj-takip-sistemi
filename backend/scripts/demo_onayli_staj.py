"""Deneme için örnek stajlar oluşturur (sahte bilgilerle, gerçek öğrenci verisi kullanmaz).

Kullanım (backend klasöründe):
    python -m scripts.demo_onayli_staj test@ogr.balikesir.edu.tr

Öğrencinin hesabına iki staj ekler:
  1. Hoca onaylamış, staj bürosuna gönderilmiş, imzalı belgesi yüklenmiş bir staj.
     Öğrenci bunun için staj defterini ve sicil fişini yükleyip hocaya gönderebilir.
  2. Defteri zaten gönderilmiş bir staj. Hoca defteri inceler, onaylar ve aktarır.
"""

import io
import sys
from datetime import date, datetime
from pathlib import Path

from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from sqlalchemy import select

from app.config import get_settings
from app.db import Base, SessionLocal, add_missing_columns, engine
from app.models import Application, DocKind, Document, InternshipKind, Role, Status, User
from app.services import calendar as cal
from app.services import workflow
from app.services.review import load_periods

FONT = "Helvetica"
_font = Path(__file__).resolve().parents[1] / "app" / "assets" / "fonts" / "LiberationSans-Regular.ttf"
if _font.exists():
    pdfmetrics.registerFont(TTFont("Demo", str(_font)))
    FONT = "Demo"


def pdf(lines: list[str]) -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    y = 800
    for line in lines:
        if y < 60:
            c.showPage()
            y = 800
        c.setFont(FONT, 11)
        c.drawString(60, y, line)
        y -= 18
    c.save()
    return buf.getvalue()


def attach(db, app: Application, kind: DocKind, name: str, data: bytes, by: User) -> None:
    folder = get_settings().upload_dir / str(app.id)
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{kind.value}-ornek-{datetime.now():%H%M%S%f}.pdf"
    path.write_bytes(data)
    db.add(Document(application=app, kind=kind, original_name=name, stored_path=str(path),
                    content_type="application/pdf", uploaded_by=by.id))


def make_app(db, student: User, no: int, start: date, company: str) -> Application:
    end = cal.compute_end_date(start, 20, load_periods(db), False, None)
    app = Application(
        student_id=student.id, full_name=student.full_name or "Deneme Öğrenci", tc_no="10000000146",
        student_no="202013000", phone="05000000000", birth_date=date(2003, 1, 1), email=student.email,
        internship_no=no, kind=InternshipKind.YAZ, start_date=start, end_date=end, work_days=20,
        company_name=company, company_address="Örnek Mah. Deneme Sok. No:1 Balıkesir",
        company_staff_count=25, company_contact_phone="02660000000", company_field="Yazılım geliştirme",
        engineer_info="3 bilgisayar mühendisi", supervisor_name="Örnek Yetkili", supervisor_title="Yazılım Müdürü",
        submitted_at=datetime.now(),
    )
    db.add(app)
    db.flush()
    return app


def walk(db, app: Application, student: User, hoca: User, steps: list[Status]) -> None:
    workflow.record(db, app, Status.TASLAK, student)
    for target in steps:
        actor = hoca if workflow.TRANSITIONS.get((app.status, target)) == Role.COMMISSION else student
        if target == Status.HOCA_INCELEMESINDE:
            workflow.record(db, app, target, actor)
        else:
            workflow.transition(db, app, target, actor)
        db.flush()


def main(email: str) -> None:
    Base.metadata.create_all(engine)
    add_missing_columns(engine)
    with SessionLocal() as db:
        student = db.scalar(select(User).where(User.email == email))
        if student is None or student.role != Role.STUDENT:
            sys.exit(f"{email} adında öğrenci hesabı yok. Önce bu e-postayla kayıt olun.")
        hoca = db.scalar(select(User).where(User.role == Role.COMMISSION))
        if hoca is None:
            sys.exit("Hoca hesabı yok. Önce bir hoca hesabı açın.")

        until_signed = [Status.HOCA_INCELEMESINDE, Status.ONAYLANDI, Status.BUROYA_GONDERILDI,
                        Status.IMZALI_BELGE_YUKLENDI]

        a1 = make_app(db, student, 1, date(2026, 7, 6), "Örnek Yazılım A.Ş. (deneme)")
        a2 = make_app(db, student, 2, date(2026, 8, 10), "Deneme Bilişim Ltd. (deneme)")
        for a in (a1, a2):
            attach(db, a, DocKind.EK1, "EK-1_imzali_ornek.pdf", pdf(["ÖRNEK BELGE", "İmzalı staj kabul formu (deneme)"]), student)
            walk(db, a, student, hoca, until_signed[:3])
            attach(db, a, DocKind.IMZALI_KABUL, "komisyon_imzali_ornek.pdf",
                   pdf(["ÖRNEK BELGE", "Komisyonun imzaladığı kabul formu (deneme)"]), hoca)
            workflow.transition(db, a, Status.IMZALI_BELGE_YUKLENDI, hoca)

        # İkinci staj: defter gönderilmiş, hoca incelemesinde
        days = ["Şirket tanıtımı, geliştirme ortamının kurulumu (Git, Python, VS Code).",
                "Mevcut REST API kodunun incelenmesi, FastAPI dokümantasyonu okundu.",
                "Kullanıcı listesi için yeni bir uç nokta yazıldı, birim testleri eklendi.",
                "React ile kullanıcı tablosu ekranı yapıldı, sayfalama eklendi.",
                "Kod incelemesinde gelen düzeltmeler yapıldı, SQL sorguları iyileştirildi.",
                "Docker ile uygulamanın test ortamına kurulması öğrenildi.",
                "Hata kayıtlarından bir performans sorunu bulundu, önbellek eklendi."]
        lines = ["STAJ DEFTERİ (ÖRNEK)", "Deneme Bilişim Ltd.", ""]
        d = a2.start_date
        for i in range(20):
            lines.append(f"{d:%d.%m.%Y} - Gün {i + 1}: {days[i % len(days)]}")
            d = cal.compute_end_date(d, 2, load_periods(db), False, None)
        attach(db, a2, DocKind.DEFTER, "staj_defteri_ornek.pdf", pdf(lines), student)
        workflow.transition(db, a2, Status.DEFTER_INCELEMEDE, student)
        db.commit()
        print(f"Eklendi: #{a1.id} imzalı belge yüklendi (defter bekliyor), #{a2.id} defter hocada.")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
