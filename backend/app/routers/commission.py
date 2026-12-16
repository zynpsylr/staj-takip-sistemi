from datetime import date, datetime
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..models import Application, CalendarEntry, DocKind, Dispatch, Status, StatusEvent, User
from ..schemas import (ApplicationOut, CalendarIn, CalendarOut, DefterSummaryOut, DispatchIn, DispatchOut,
                       EndDateOut, ReviewIn, TransferIn)
from ..security import commission_only, current_user
from ..services import calendar as cal
from ..services import workflow
from ..services.ai import get_provider
from ..services.excel import transfer_bytes, write_ek3
from ..services.mail import send_mail
from ..services.review import active_doc, load_periods, save_upload
from .applications import to_out

router = APIRouter(prefix="/api", tags=["komisyon"])


def get_app(db: Session, app_id: int) -> Application:
    app = db.get(Application, app_id)
    if app is None:
        raise HTTPException(404, "Başvuru bulunamadı")
    return app


def do_transition(db: Session, app: Application, target: Status, user: User, note: str | None):
    try:
        workflow.transition(db, app, target, user, note)
    except workflow.TransitionError as e:
        raise HTTPException(409, str(e))


@router.get("/review/applications", response_model=list[ApplicationOut])
def list_applications(status: Status | None = None, q: str | None = None,
                      _: User = Depends(commission_only), db: Session = Depends(get_db)):
    stmt = select(Application).order_by(Application.updated_at.desc())
    if status:
        stmt = stmt.where(Application.status == status)
    else:
        stmt = stmt.where(Application.status != Status.TASLAK)  # taslaklar komisyona görünmez
    if q:
        like = f"%{q}%"
        stmt = stmt.where(Application.full_name.ilike(like) | Application.student_no.ilike(like)
                          | Application.company_name.ilike(like))
    return [to_out(a) for a in db.scalars(stmt).all()]


@router.post("/review/applications/{app_id}/approve", response_model=ApplicationOut)
def approve(app_id: int, body: ReviewIn, user: User = Depends(commission_only), db: Session = Depends(get_db)):
    app = get_app(db, app_id)
    do_transition(db, app, Status.ONAYLANDI, user, body.note)
    db.commit()
    return to_out(app)


@router.post("/review/applications/{app_id}/request-revision", response_model=ApplicationOut)
def request_revision(app_id: int, body: ReviewIn, user: User = Depends(commission_only),
                     db: Session = Depends(get_db)):
    if not (body.note or "").strip():
        raise HTTPException(400, "Öğrenciye ne düzeltmesi gerektiğini yazın")
    app = get_app(db, app_id)
    do_transition(db, app, Status.DUZELTME_ISTENDI, user, body.note)
    db.commit()
    return to_out(app)


@router.post("/review/dispatch", response_model=DispatchOut, status_code=201)
def dispatch(body: DispatchIn, user: User = Depends(commission_only), db: Session = Depends(get_db)):
    """Seçilen onaylı başvuruları tek EK-3 Excel ile tek e-postada staj bürosuna gönderir."""
    s = get_settings()
    apps = db.scalars(select(Application).where(Application.id.in_(body.application_ids))
                      .order_by(Application.full_name)).all()
    if len(apps) != len(set(body.application_ids)):
        raise HTTPException(404, "Bazı başvurular bulunamadı")
    not_ready = [a.full_name for a in apps if a.status != Status.ONAYLANDI]
    if not_ready:
        raise HTTPException(409, "Yalnızca onaylanmış başvurular gönderilebilir: " + ", ".join(not_ready))
    recipient = body.recipient or s.staj_burosu_email
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    excel = write_ek3(apps, s.upload_dir / "gonderimler" / f"EK-3_{stamp}.xlsx")
    d = Dispatch(sent_by=user.id, recipient=recipient, excel_path=str(excel), application_ids=[a.id for a in apps])
    db.add(d)
    db.flush()
    for a in apps:
        a.dispatch_id = d.id
        workflow.transition(db, a, Status.BUROYA_GONDERILDI, user, f"Toplu gönderim #{d.id}")
    names = "\n".join(f"- {a.full_name} ({a.student_no}), {a.start_date:%d.%m.%Y}-{a.end_date:%d.%m.%Y}"
                      for a in apps)
    send_mail(recipient, f"Staj sigorta girişi - {len(apps)} öğrenci (Bilgisayar Mühendisliği)",
              f"Sayın yetkili,\n\nAşağıdaki öğrencilerin staj sigorta girişlerinin yapılmasını rica ederiz. "
              f"Bilgiler ekteki EK-3 listesindedir.\n\n{names}\n\nStaj Komisyonu", [Path(excel)])
    db.commit()
    return d


@router.get("/review/dispatches", response_model=list[DispatchOut])
def dispatches(_: User = Depends(commission_only), db: Session = Depends(get_db)):
    return db.scalars(select(Dispatch).order_by(Dispatch.created_at.desc())).all()


@router.get("/review/dispatches/{dispatch_id}/excel")
def dispatch_excel(dispatch_id: int, _: User = Depends(commission_only), db: Session = Depends(get_db)):
    d = db.get(Dispatch, dispatch_id)
    if d is None:
        raise HTTPException(404, "Gönderim bulunamadı")
    return FileResponse(d.excel_path, filename=Path(d.excel_path).name)


@router.post("/review/applications/{app_id}/signed-document", response_model=ApplicationOut)
def upload_signed(app_id: int, file: UploadFile = File(...), user: User = Depends(commission_only),
                  db: Session = Depends(get_db)):
    """Komisyonun imzaladığı kabul formunu yükler; öğrenci görür ve SGK hatırlatması alır."""
    app = get_app(db, app_id)
    if app.status != Status.BUROYA_GONDERILDI:
        raise HTTPException(409, "İmzalı belge staj bürosuna gönderimden sonra yüklenir")
    save_upload(db, app, DocKind.IMZALI_KABUL, file, user)
    do_transition(db, app, Status.IMZALI_BELGE_YUKLENDI, user, None)
    db.commit()
    db.refresh(app)
    return to_out(app)


@router.post("/review/applications/{app_id}/defter/approve", response_model=ApplicationOut)
def approve_defter(app_id: int, body: ReviewIn, user: User = Depends(commission_only), db: Session = Depends(get_db)):
    """Defter ve sicil fişi uygun: staj onaylanır."""
    app = get_app(db, app_id)
    do_transition(db, app, Status.STAJ_ONAYLANDI, user, body.note)
    db.commit()
    return to_out(app)


@router.post("/review/applications/{app_id}/defter/request-revision", response_model=ApplicationOut)
def defter_revision(app_id: int, body: ReviewIn, user: User = Depends(commission_only), db: Session = Depends(get_db)):
    if not (body.note or "").strip():
        raise HTTPException(400, "Öğrenciye defterde neyi düzeltmesi gerektiğini yazın")
    app = get_app(db, app_id)
    do_transition(db, app, Status.DEFTER_DUZELTME_ISTENDI, user, body.note)
    db.commit()
    return to_out(app)


SICIL_STATUSES = (Status.IMZALI_BELGE_YUKLENDI, Status.DEFTER_BEKLENIYOR, Status.DEFTER_INCELEMEDE,
                  Status.DEFTER_DUZELTME_ISTENDI, Status.STAJ_ONAYLANDI)


@router.post("/review/applications/{app_id}/sicil", response_model=ApplicationOut)
def upload_sicil(app_id: int, file: UploadFile = File(...), user: User = Depends(commission_only),
                 db: Session = Depends(get_db)):
    """Kapalı zarfla elden gelen sicil fişini hoca tarayıp yükler."""
    app = get_app(db, app_id)
    if app.status not in SICIL_STATUSES:
        raise HTTPException(409, "Sicil fişi imzalı belge yüklendikten sonra eklenir")
    save_upload(db, app, DocKind.SICIL, file, user)
    db.commit()
    db.refresh(app)
    return to_out(app)


@router.get("/review/applications/{app_id}/defter-summary", response_model=DefterSummaryOut)
def defter_summary(app_id: int, _: User = Depends(commission_only), db: Session = Depends(get_db)):
    """Defterin metnini çıkarıp hoca için kısa özet üretir. Karar vermez."""
    app = get_app(db, app_id)
    doc = active_doc(app, DocKind.DEFTER)
    if doc is None:
        raise HTTPException(404, "Defter yüklenmemiş")
    text, pages = "", 0
    if doc.stored_path.lower().endswith(".pdf"):
        from pypdf import PdfReader

        try:
            reader = PdfReader(doc.stored_path)
            pages = len(reader.pages)
            text = "\n".join((p.extract_text() or "") for p in reader.pages)
        except Exception:
            text = ""
    provider = get_provider()
    try:
        summary = provider.summarize_defter(text)
        source = provider.source
    except Exception:
        from ..services.ai import MockProvider

        summary, source = MockProvider().summarize_defter(text), "basit"
    return DefterSummaryOut(pages=pages, summary=summary, source=source)


@router.post("/review/transfer", response_model=list[ApplicationOut])
def transfer(body: TransferIn, user: User = Depends(commission_only), db: Session = Depends(get_db)):
    """Onaylanan stajları danışmanların gördüğü listeye aktarır; öğrenciye bildirim gider."""
    apps = db.scalars(select(Application).where(Application.id.in_(body.application_ids))).all()
    if len(apps) != len(set(body.application_ids)):
        raise HTTPException(404, "Bazı başvurular bulunamadı")
    not_ready = [a.full_name for a in apps if a.status != Status.STAJ_ONAYLANDI]
    if not_ready:
        raise HTTPException(409, "Yalnızca onaylanmış stajlar aktarılabilir: " + ", ".join(not_ready))
    for a in apps:
        workflow.transition(db, a, Status.AKTARILDI, user, None)
    db.commit()
    return [to_out(a) for a in apps]


@router.get("/review/transfers/excel")
def transfers_excel(_: User = Depends(commission_only), db: Session = Depends(get_db)):
    """Aktarılan tüm stajların Excel listesi (danışmanlar için)."""
    apps = db.scalars(select(Application).where(Application.status == Status.AKTARILDI)
                      .order_by(Application.full_name)).all()
    rows = []
    for a in apps:
        when = db.scalar(select(StatusEvent.created_at).where(StatusEvent.application_id == a.id,
                         StatusEvent.to_status == Status.AKTARILDI).order_by(StatusEvent.created_at.desc()))
        rows.append((a, when))
    return Response(transfer_bytes(rows),
                    media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="aktarilan_stajlar.xlsx"'})


# --- Akademik takvim ---

@router.get("/calendar", response_model=list[CalendarOut])
def list_calendar(_: User = Depends(current_user), db: Session = Depends(get_db)):
    return db.scalars(select(CalendarEntry).order_by(CalendarEntry.start)).all()


@router.get("/calendar/overview")
def calendar_overview(_: User = Depends(current_user), db: Session = Depends(get_db)):
    """Resmi akademik takvimin staj açısından özeti, öğretim yılı bazında."""
    periods = load_periods(db)
    return [cal.year_overview(y, periods) for y in cal.academic_years(periods)]


@router.post("/calendar", response_model=CalendarOut, status_code=201)
def add_calendar(body: CalendarIn, _: User = Depends(commission_only), db: Session = Depends(get_db)):
    if body.end < body.start:
        raise HTTPException(400, "Bitiş başlangıçtan önce olamaz")
    e = CalendarEntry(**body.model_dump())
    db.add(e)
    db.commit()
    return e


@router.delete("/calendar/{entry_id}", status_code=204)
def delete_calendar(entry_id: int, _: User = Depends(commission_only), db: Session = Depends(get_db)):
    e = db.get(CalendarEntry, entry_id)
    if e:
        db.delete(e)
        db.commit()


@router.get("/calendar/end-date", response_model=EndDateOut)
def end_date(start: date, days: float, saturday: bool = False, weekdays: str | None = None,
             _: User = Depends(current_user), db: Session = Depends(get_db)):
    """Başlangıç ve iş günü sayısından bitiş tarihini hesaplar (formdaki canlı hesap için)."""
    periods = load_periods(db)
    wd = [int(x) for x in weekdays.split(",")] if weekdays else None
    try:
        end = cal.compute_end_date(start, days, periods, saturday, wd)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return EndDateOut(end_date=end, earliest_summer_start=cal.earliest_summer_start(start.year, periods))
