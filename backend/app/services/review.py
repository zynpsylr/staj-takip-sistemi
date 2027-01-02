"""Başvuru oluşturma/güncelleme sırasında çalışan ortak işlemler."""

import uuid
from datetime import date
from pathlib import Path

from fastapi import HTTPException, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import Application, CalendarEntry, DocKind, Document, Status, User
from . import calendar as cal
from .ai import get_provider, unknown_checks
from .checks import run_rule_checks

ALLOWED_TYPES = {"application/pdf": ".pdf", "image/png": ".png", "image/jpeg": ".jpg"}


def load_periods(db: Session) -> list[cal.Period]:
    rows = db.scalars(select(CalendarEntry)).all()
    return [cal.Period(r.kind, r.start, r.end, r.label) for r in rows]


def save_upload(db: Session, app: Application, kind: DocKind, file: UploadFile, user: User,
                *, replace: bool = True) -> Document:
    s = get_settings()
    ext = ALLOWED_TYPES.get(file.content_type or "")
    if ext is None:
        raise HTTPException(400, f"{file.filename}: yalnızca PDF, PNG veya JPG yüklenebilir")
    data = file.file.read()
    if len(data) > s.max_upload_mb * 1024 * 1024:
        raise HTTPException(400, f"{file.filename}: dosya {s.max_upload_mb} MB sınırını aşıyor")
    folder = s.upload_dir / str(app.id)
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{kind.value}-{uuid.uuid4().hex}{ext}"
    path.write_bytes(data)
    for old in app.documents:
        if replace and old.kind == kind and old.active:
            old.active = False
    doc = Document(application=app, kind=kind, original_name=file.filename or path.name,
                   stored_path=str(path), content_type=file.content_type, uploaded_by=user.id)
    db.add(doc)
    return doc


def active_doc(app: Application, kind: DocKind) -> Document | None:
    return next((d for d in app.documents if d.kind == kind and d.active), None)


def previous_days(db: Session, app: Application) -> float:
    """Aynı öğrencinin diğer (reddedilmemiş) stajlarının toplam günü."""
    others = db.scalars(select(Application).where(Application.student_id == app.student_id,
                                                  Application.id != app.id)).all()
    return sum(o.work_days for o in others if o.status not in (Status.DUZELTME_ISTENDI, Status.TASLAK, Status.IPTAL))


def run_checks(db: Session, app: Application, applied_on: date | None = None) -> None:
    s = get_settings()
    periods = load_periods(db)
    rules = run_rule_checks(app, periods, applied_on or date.today(), active_doc(app, DocKind.EK2) is not None,
                            previous_days(db, app), s.required_days_per_internship, s.total_required_days)
    ek1 = active_doc(app, DocKind.EK1)
    try:
        visual = get_provider().check_application(app, Path(ek1.stored_path) if ek1 else None)
    except Exception:  # YZ hatası başvuruyu engellemez; hata ayrıntıları öğrenciye gösterilmez.
        visual = unknown_checks("YZ ön kontrolü tamamlanamadı; belgeyi hoca incelemeli.")
    app.checks = [c.dict() for c in sorted(rules + visual, key=lambda c: c.no)]


def fill_dates(db: Session, app: Application) -> None:
    if app.start_date is None:
        app.end_date = None
        return
    weekdays = app.weekdays if app.kind.value == "donem_ici" else None
    app.end_date = cal.compute_end_date(app.start_date, app.work_days, load_periods(db),
                                        app.saturday_included, weekdays)
