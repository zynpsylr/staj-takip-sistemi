"""Deneme için örnek stajlar oluşturur (sahte bilgilerle, gerçek öğrenci verisi kullanmaz).

Kullanım (backend klasöründe):
    python -m scripts.demo_onayli_staj test@ogr.balikesir.edu.tr

Öğrencinin hesabına hoca onaylamış, staj bürosuna gönderilmiş, imzalı belgesi yüklenmiş bir staj
ekler. Öğrenci bunun için staj defterini ve sicil fişini yükleyip hocaya gönderebilir.
Bir öğrencinin en fazla 2 stajı olur (20 + 20 gün); 2 stajı olan öğrenciye eklenmez.
"""

import sys
from datetime import date, datetime, timedelta
from pathlib import Path

from sqlalchemy import select

from app.config import get_settings
from app.db import Base, SessionLocal, add_missing_columns, engine
from app.models import Application, DocKind, Document, InternshipKind, Role, Status, User
from app.services import calendar as cal
from app.routers.forms import _render
from app.services import workflow
from app.services.review import load_periods
from app.services.ornek_belgeler import commission_signed, company_signed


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
        student_no=student.student_no or "202113709001", phone="05000000000", birth_date=date(2003, 1, 1), email=student.email,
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

        existing = db.scalars(select(Application).where(Application.student_id == student.id)).all()
        if len(existing) >= 2:
            sys.exit("Bu öğrencinin zaten 2 stajı var; bir öğrencinin en fazla 2 stajı olur.")

        start = max([date(2026, 7, 6)] + [e.end_date + timedelta(days=14) for e in existing])
        a = make_app(db, student, len(existing) + 1, start, "Örnek Yazılım A.Ş. (deneme)")
        signed = company_signed(_render(db, a, "ek1")[1])
        attach(db, a, DocKind.EK1, "EK-1_imzali_ornek.pdf", signed, student)
        attach(db, a, DocKind.IMZALI_KABUL, "komisyon_imzali_ornek.pdf",
               commission_signed(signed), hoca)
        walk(db, a, student, hoca, [Status.HOCA_INCELEMESINDE, Status.ONAYLANDI, Status.BUROYA_GONDERILDI])
        db.commit()
        print(f"Eklendi: #{a.id} {a.company_name}, hoca onaylı, staj defteri bekliyor.")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
