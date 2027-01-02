import logging
import smtplib
import threading
from uuid import uuid4
from datetime import date, datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, Response
from sqlalchemy import select, update
from sqlalchemy.orm import Session, selectinload

from ..config import get_settings
from ..db import get_db
from ..models import Application, CalendarEntry, DocKind, Dispatch, InternshipKind, Notification, RequestKind, RequestStatus, Status, StatusEvent, User
from ..schemas import (ApplicationOut, CalendarIn, CalendarOut, DefterSummaryOut, DispatchIn, DispatchMailOut, DispatchOut,
                       DispatchPreviewOut, CompletedInternshipOut, EndDateOut, RequestDecisionIn, ReviewIn, RevisionIn)
from ..security import commission_only, current_user
from ..services import calendar as cal
from ..services import student_requests, submission_policy, workflow
from ..services.ai import MockProvider, get_provider, read_defter
from ..services import calendar_import
from ..services.app_settings import bureau_email, get_json, set_bureau_email
from ..services.excel import completed_bytes, ek3_bytes, write_ek3
from ..services.mail import find_outbox_mail, mail_mode, send_mail
from ..services.review import active_doc, load_periods, save_upload
from .applications import to_out

router = APIRouter(prefix="/api", tags=["komisyon"])
log = logging.getLogger(__name__)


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
    except (smtplib.SMTPException, OSError):
        db.rollback()
        raise HTTPException(502, "E-posta gönderilemediği için işlem kaydedilmedi. Tekrar dene.")


@router.get("/review/applications", response_model=list[ApplicationOut])
def list_applications(status: Status | None = None, q: str | None = None,
                      _: User = Depends(commission_only), db: Session = Depends(get_db)):
    # Belgeler ve geçmiş toplu yüklenir; yoksa her başvuru için ayrı sorgu gider.
    stmt = (select(Application).options(selectinload(Application.documents), selectinload(Application.events),
                                        selectinload(Application.requests))
            .order_by(Application.updated_at.desc()))
    if status:
        stmt = stmt.where(Application.status == status)
    else:
        stmt = stmt.where(Application.status != Status.TASLAK)  # taslaklar komisyona görünmez
    if q:
        like = f"%{q}%"
        stmt = stmt.where(Application.full_name.ilike(like) | Application.student_no.ilike(like)
                          | Application.company_name.ilike(like))
    return [to_out(a) for a in db.scalars(stmt).all()]


@router.get("/review/dispatch/pending", response_model=list[ApplicationOut])
def pending_dispatch(_: User = Depends(commission_only), db: Session = Depends(get_db)):
    apps = db.scalars(select(Application).where(Application.dispatch_id.is_(None))
                      .order_by(Application.updated_at.desc())).all()
    return [to_out(a) for a in apps if workflow.awaiting_dispatch(a)]


@router.post("/review/applications/{app_id}/approve", response_model=ApplicationOut)
def approve(app_id: int, note: str | None = Form(None), file: UploadFile | None = File(None),
            user: User = Depends(commission_only), db: Session = Depends(get_db)):
    """Komisyonun imzaladığı belgeyle onaylar; belge öğrenciye e-postayla gider ve başvurusunda görünür.

    Belge zorunludur. E-posta gönderilemezse onay da kaydedilmez.
    """
    app = get_app(db, app_id)
    if not workflow.can_transition(app.status, Status.ONAYLANDI, user.role):
        raise HTTPException(409, f"{workflow.LABELS[app.status]} durumundaki başvuru onaylanamaz.")
    if file is None:
        raise HTTPException(400, "Onaylamak için imzaladığın belgeyi ekle.")
    doc = save_upload(db, app, DocKind.IMZALI_KABUL, file, user)
    path = Path(doc.stored_path)
    try:
        workflow.transition(db, app, Status.ONAYLANDI, user, note or None,
                            attachments=[(doc.original_name, path.read_bytes(), doc.content_type)])
    except (smtplib.SMTPException, OSError):
        db.rollback()
        try:
            path.unlink(missing_ok=True)
        except OSError:
            log.warning("Kaydedilmeyen imzalı belge kaldırılamadı.")
        raise HTTPException(502, "E-posta gönderilemediği için onay kaydedilmedi. Tekrar dene.")
    db.commit()
    db.refresh(app)
    return to_out(app)


def revision_documents(app: Application, ids: list[int]) -> list[str]:
    names = {DocKind.EK1: "EK-1 (imzalı)" if app.kind == InternshipKind.YAZ else "EK-1A (imzalı)",
             DocKind.EK2: "EK-2 (imzalı)", DocKind.TRANSKRIPT: "Transkript"}
    docs = {d.id: names[d.kind] for d in app.documents if d.active and d.kind in names}
    if any(i not in docs for i in ids):
        raise HTTPException(400, "Seçilen belge bu başvuruda yok")
    return [name for i, name in docs.items() if i in ids]


@router.post("/review/applications/{app_id}/request-revision", response_model=ApplicationOut)
def request_revision(app_id: int, body: RevisionIn, user: User = Depends(commission_only),
                     db: Session = Depends(get_db)):
    if not (body.note or "").strip():
        raise HTTPException(400, "Öğrenciye ne düzeltmesi gerektiğini yazın")
    app = get_app(db, app_id)
    if student_requests.pending(app):
        raise HTTPException(409, "Önce öğrencinin bekleyen talebini sonuçlandır.")
    note = body.note.strip()
    documents = revision_documents(app, body.document_ids)
    if documents:  # notla birlikte bildirimde, e-postada ve öğrencinin ekranında görünür
        note += "\nDüzeltilecek belgeler: " + ", ".join(documents)
    do_transition(db, app, Status.DUZELTME_ISTENDI, user, note)
    signed = active_doc(app, DocKind.IMZALI_KABUL)
    if signed:  # geri alınan onayın imzalı belgesi geçerliliğini yitirir
        signed.active = False
    db.commit()
    return to_out(app)


@router.post("/review/applications/{app_id}/requests/{request_id}", response_model=ApplicationOut)
def decide_request(app_id: int, request_id: int, body: RequestDecisionIn, user: User = Depends(commission_only),
                   db: Session = Depends(get_db)):
    """Öğrencinin değişiklik, iptal ya da sağlık raporu talebini sonuçlandırır."""
    app = get_app(db, app_id)
    request = next((r for r in app.requests if r.id == request_id), None)
    if request is None:
        raise HTTPException(404, "Talep bulunamadı")
    if request.status != RequestStatus.BEKLIYOR or app.status not in student_requests.OPEN_STATUSES:
        raise HTTPException(409, "Bu talep zaten sonuçlandı. Sayfayı yenile.")
    note = (body.note or "").strip()
    if not body.accept and not note:
        raise HTTPException(400, "Öğrenciye neden kabul etmediğini yaz")
    name = student_requests.NAMES[request.kind]
    request.status = RequestStatus.KABUL if body.accept else RequestStatus.RET
    request.response, request.resolved_by, request.resolved_at = note or None, user.id, datetime.now(timezone.utc)
    suffix = f"\nKomisyon notu: {note}" if note else ""
    try:
        if body.accept and request.kind == RequestKind.DEGISIKLIK:
            # Eski tarih/işyeri için imzalanan formlar geçersizdir: öğrenci yenisini imzalatıp yeniden gönderir
            for d in app.documents:
                if d.kind in (DocKind.EK1, DocKind.EK2, DocKind.IMZALI_KABUL):
                    d.active = False
            app.dispatch_id = None
            text = "Değişiklik talebin kabul edildi. Bilgileri güncelle, yeni formu imzalatıp yeniden gönder."
            workflow.record(db, app, Status.DUZELTME_ISTENDI, user, text + (f"\n{note}" if note else ""),
                            message="Değişiklik talebiniz kabul edildi. Başvurunuzdaki bilgileri güncelleyip yeni formu imzalatarak "
                                    "yeniden gönderiniz. Yeni onay gelmeden staja başlamayınız." + suffix)
        elif body.accept and request.kind == RequestKind.IPTAL:
            workflow.record(db, app, Status.IPTAL, user, note or None,
                            message="Staj iptal talebiniz kabul edildi, stajınız iptal edildi." + suffix)
        else:
            outcome = "kabul edildi" if body.accept else "kabul edilmedi"
            message = f"{name} {outcome}."
            if body.accept:  # sağlık raporu
                periods = load_periods(db)
                end = body.end_date or student_requests.suggested_end(app, request, periods)
                if end < app.end_date:
                    raise HTTPException(400, "Yeni bitiş tarihi şimdiki bitişten önce olamaz.")
                days = student_requests.missed_days(app, request, periods)
                message += f" {days:g} iş günü stajdan sayılmadı."
                if end != app.end_date:
                    message += f" Stajın yeni bitişi: {end:%d.%m.%Y}."
                app.end_date = end
            db.add(StatusEvent(application=app, from_status=app.status, to_status=app.status, actor_id=user.id,
                               note=message + (f" Komisyon notu: {note}" if note else "")))
            db.add(Notification(user_id=app.student_id, application_id=app.id, message=message + suffix))
            send_mail(app.email, f"Staj başvurusu: {name} {outcome}", message + suffix)
    except (smtplib.SMTPException, OSError):
        db.rollback()
        raise HTTPException(502, "E-posta gönderilemediği için karar kaydedilmedi. Tekrar dene.")
    db.commit()
    db.refresh(app)
    return to_out(app)


def dispatchable(db: Session, ids: set[int]) -> list[Application]:
    """Seçilen başvurular; biri bile büroya gönderilemeyecek durumdaysa hata verir."""
    apps = list(db.scalars(select(Application).where(Application.id.in_(ids)).order_by(Application.full_name)))
    if len(apps) != len(ids):
        raise HTTPException(404, "Bazı başvurular bulunamadı")
    if not all(workflow.awaiting_dispatch(a) for a in apps):
        raise HTTPException(409, "Yalnızca komisyon onaylı ve daha önce gönderilmemiş başvurular seçilebilir.")
    return apps


def student_lines(apps: list[Application]) -> str:
    return "\n".join(f"- {a.full_name} ({a.student_no}), {a.start_date:%d.%m.%Y}-{a.end_date:%d.%m.%Y}" for a in apps)


def bureau_mail(apps: list[Application]) -> tuple[str, str]:
    """Büroya giden e-postanın hazır metni: (konu, mesaj)."""
    return (f"Staj sigorta girişi - {len(apps)} öğrenci (Bilgisayar Mühendisliği)",
            "Sayın yetkili,\n\nAşağıdaki öğrencilerin staj sigorta girişlerinin yapılmasını rica ederiz. "
            f"Bilgiler ekteki EK-3 listesindedir.\n\n{student_lines(apps)}\n\nStaj Komisyonu")


@router.get("/review/dispatch/preview", response_model=DispatchPreviewOut)
def dispatch_preview(ids: list[int] = Query(min_length=1), _: User = Depends(commission_only),
                     db: Session = Depends(get_db)):
    """Göndermeden önce hocaya gösterilen e-posta. Hiçbir şey göndermez, kaydetmez."""
    apps = dispatchable(db, set(ids))
    subject, body = bureau_mail(apps)
    return DispatchPreviewOut(recipient=bureau_email(db), mode="outbox" if mail_mode() == "demo" or not get_settings().smtp_host else "smtp",
                              subject=subject, body=body, student_list=student_lines(apps))


@router.get("/review/dispatch/preview/excel")
def dispatch_preview_excel(ids: list[int] = Query(min_length=1), _: User = Depends(commission_only),
                           db: Session = Depends(get_db)):
    return Response(ek3_bytes(dispatchable(db, set(ids))),
                    media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="EK-3.xlsx"', "Cache-Control": "no-store"})


@router.post("/review/dispatch", response_model=DispatchOut, status_code=201)
def dispatch(body: DispatchIn, user: User = Depends(commission_only), db: Session = Depends(get_db)):
    """Seçilen onaylı başvuruları tek EK-3 dosyasıyla tek e-postada staj bürosuna gönderir."""
    s = get_settings()
    ids = set(body.application_ids)
    apps = dispatchable(db, ids)
    default = bureau_email(db)
    recipient = body.recipient or default
    if recipient != default:  # gönderim başarısız olursa geri alınır
        set_bureau_email(db, recipient)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    excel = s.upload_dir / "gonderimler" / f"EK-3_{stamp}_{uuid4().hex[:12]}.xlsx"
    d = Dispatch(sent_by=user.id, recipient=recipient, excel_path=str(excel), application_ids=[a.id for a in apps])
    db.add(d)
    db.flush()
    # Aynı başvuru eşzamanlı ikinci bir toplu gönderime giremesin.
    claimed = db.execute(update(Application).where(
        Application.id.in_(ids), Application.dispatch_id.is_(None),
    ).values(dispatch_id=d.id).execution_options(synchronize_session=False))
    if claimed.rowcount != len(ids):
        db.rollback()
        raise HTTPException(409, "Seçilen kayıtlardan biri değişti. Listeyi yenileyip tekrar kontrol edin.")
    subject, text = bureau_mail(apps)
    d.subject, d.body = body.subject or subject, body.body or text
    for a in apps:
        if a.status == Status.ONAYLANDI:
            workflow.transition(db, a, Status.BUROYA_GONDERILDI, user, f"Toplu gönderim #{d.id}", email=False)
        else:
            # Sonraki aşamaya geçmiş başvurunun durumu değişmez; gönderim yine geçmişe ve bildirimlere yazılır
            db.add(StatusEvent(application=a, from_status=a.status, to_status=a.status, actor_id=user.id,
                               note="Staj bürosuna gönderildi"))
            db.add(Notification(user_id=a.student_id, application_id=a.id,
                                message=workflow.MESSAGES[Status.BUROYA_GONDERILDI]))
    db.flush()
    try:
        write_ek3(apps, excel)
        send_mail(recipient, d.subject, d.body, [excel])
    except (smtplib.SMTPException, OSError):
        db.rollback()
        try:
            excel.unlink(missing_ok=True)
        except OSError:
            log.warning("Başarısız gönderim dosyası kaldırılamadı.")
        raise HTTPException(502, "Gönderim tamamlanamadı. Geçmişi ve posta durumunu kontrol edin.")
    db.commit()
    # Uygulama içi bildirim kaydedildi. Ek öğrenci e-postası, büro gönderimini geri alamaz.
    for a in apps:
        try:
            send_mail(a.email, "Staj başvurusu: Staj bürosuna gönderildi",
                      workflow.MESSAGES[Status.BUROYA_GONDERILDI])
        except (smtplib.SMTPException, OSError):
            log.warning("Bir öğrenciye staj durum e-postası gönderilemedi.")
    return d


@router.get("/review/dispatches", response_model=list[DispatchOut])
def dispatches(_: User = Depends(commission_only), db: Session = Depends(get_db)):
    return db.scalars(select(Dispatch).order_by(Dispatch.created_at.desc())).all()


@router.get("/review/dispatches/{dispatch_id}/mail", response_model=DispatchMailOut)
def dispatch_mail(dispatch_id: int, _: User = Depends(commission_only), db: Session = Depends(get_db)):
    """Gönderimde büroya giden e-posta. Metni saklanmamış eski gönderimlerde outbox'a bakılır."""
    d = db.get(Dispatch, dispatch_id)
    if d is None:
        raise HTTPException(404, "Gönderim bulunamadı")
    attachment = Path(d.excel_path).name
    subject, body = (d.subject, d.body) if d.body else (find_outbox_mail(attachment) or (None, None))
    students = db.scalars(select(Application.full_name).where(Application.id.in_(d.application_ids))
                          .order_by(Application.full_name)).all()
    return DispatchMailOut(recipient=d.recipient, created_at=d.created_at, subject=subject, body=body,
                           attachment=attachment, students=students)


@router.get("/review/dispatches/{dispatch_id}/excel")
def dispatch_excel(dispatch_id: int, _: User = Depends(commission_only), db: Session = Depends(get_db)):
    d = db.get(Dispatch, dispatch_id)
    if d is None:
        raise HTTPException(404, "Gönderim bulunamadı")
    return FileResponse(d.excel_path, filename=Path(d.excel_path).name)


@router.post("/review/applications/{app_id}/defter/approve", response_model=ApplicationOut)
def approve_defter(app_id: int, body: ReviewIn, user: User = Depends(commission_only), db: Session = Depends(get_db)):
    """Defter ve sicil fişi uygun: staj onaylanır."""
    app = get_app(db, app_id)
    if not app.sicil_received_at or active_doc(app, DocKind.DEFTER) is None:
        raise HTTPException(409, "Stajı onaylamak için defter ve sicil fişinin elden teslim kaydı gerekir.")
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


SICIL_STATUSES = (Status.BUROYA_GONDERILDI, Status.IMZALI_BELGE_YUKLENDI, Status.DEFTER_BEKLENIYOR,
                  Status.DEFTER_INCELEMEDE, Status.DEFTER_DUZELTME_ISTENDI, Status.STAJ_ONAYLANDI, Status.AKTARILDI)


@router.post("/review/applications/{app_id}/sicil-received", response_model=ApplicationOut)
def record_sicil_receipt(app_id: int, user: User = Depends(commission_only), db: Session = Depends(get_db)):
    """Kapalı zarfın fiziksel teslimini kaydet. Tarama bu kaydın yerine geçmez."""
    app = get_app(db, app_id)
    if app.status not in SICIL_STATUSES:
        raise HTTPException(409, "Sicil fişi bu aşamada teslim alınamaz.")
    if app.sicil_received_at is None:
        now = datetime.now(timezone.utc)
        changed = db.execute(update(Application).where(
            Application.id == app_id, Application.sicil_received_at.is_(None),
            Application.status.in_(SICIL_STATUSES),
        ).values(sicil_received_at=now).execution_options(synchronize_session=False))
        if changed.rowcount == 1:
            db.add(StatusEvent(application=app, from_status=app.status, to_status=app.status,
                               actor_id=user.id, note="Kapalı zarfla gelen sicil fişi teslim alındı."))
        db.commit()
        db.refresh(app)
        if app.sicil_received_at is None:
            raise HTTPException(409, "Başvurunun durumu değişti; tekrar kontrol edin.")
    return to_out(app)


@router.post("/review/applications/{app_id}/sicil", response_model=ApplicationOut)
def upload_sicil(app_id: int, file: UploadFile = File(...), user: User = Depends(commission_only),
                 db: Session = Depends(get_db)):
    """Kapalı zarfla elden gelen sicil fişini hoca tarayıp yükler."""
    app = get_app(db, app_id)
    if app.status not in SICIL_STATUSES:
        raise HTTPException(409, "Sicil fişi staj bürosuna gönderimden sonra eklenir")
    save_upload(db, app, DocKind.SICIL, file, user)
    db.commit()
    db.refresh(app)
    return to_out(app)


SUMMARY_LOCK = threading.Lock()  # aynı defter için iki kez YZ çağrısı yapılmasın


def make_summary(db: Session, app_id: int, *, refresh: bool) -> DefterSummaryOut:
    with SUMMARY_LOCK:
        doc = active_doc(get_app(db, app_id), DocKind.DEFTER)
        if doc is None:
            raise HTTPException(404, "Defter yüklenmemiş")
        db.refresh(doc)
        provider = get_provider()
        ai_on = provider.source == "yz"
        if refresh and not ai_on:
            raise HTTPException(409, "YZ bağlı değil")
        if doc.summary and not refresh and (doc.summary_source == "yz" or ai_on):
            return DefterSummaryOut(pages=doc.summary_pages or 0, summary=doc.summary,
                                    source=doc.summary_source or "basit", can_refresh=ai_on)
        path = Path(doc.stored_path)
        text, pages = read_defter(path)
        try:
            summary, source = provider.summarize_defter(text, path, pages), provider.source
        except Exception as e:  # YZ hatası hocanın işini durdurmaz; ayrıntı gösterilmez.
            log.warning("Defter özeti YZ ile üretilemedi: %s", type(e).__name__)
            if doc.summary_source == "yz":
                raise HTTPException(502, "Özet yenilenemedi; önceki özet duruyor.")
            summary, source = MockProvider().summarize_defter(text), "basit"
        if ai_on:  # basit özet de saklanır ki hata sürerken her açılışta yeniden çağrılmasın
            doc.summary, doc.summary_source, doc.summary_pages = summary, source, pages
            db.commit()
        return DefterSummaryOut(pages=pages, summary=summary, source=source, can_refresh=ai_on)


@router.get("/review/applications/{app_id}/defter-summary", response_model=DefterSummaryOut)
def defter_summary(app_id: int, _: User = Depends(commission_only), db: Session = Depends(get_db)):
    """Hoca için defter özeti. Karar vermez; YZ özeti defterle birlikte saklanır."""
    return make_summary(db, app_id, refresh=False)


@router.post("/review/applications/{app_id}/defter-summary", response_model=DefterSummaryOut)
def refresh_defter_summary(app_id: int, _: User = Depends(commission_only), db: Session = Depends(get_db)):
    return make_summary(db, app_id, refresh=True)


def completed_applications(db: Session) -> list[Application]:
    """Excel ve liste birebir aynı uygunluk koşulunu kullanır."""
    stmt = select(Application).where(
        Application.status.in_((Status.STAJ_ONAYLANDI, Status.AKTARILDI)),
        Application.sicil_received_at.is_not(None),
        Application.documents.any(kind=DocKind.DEFTER, active=True),
    ).order_by(Application.end_date.desc(), Application.full_name, Application.id)
    return list(db.scalars(stmt))


@router.get("/review/completed", response_model=list[CompletedInternshipOut])
def list_completed(_: User = Depends(commission_only), db: Session = Depends(get_db)):
    result = [CompletedInternshipOut.model_validate(app) for app in completed_applications(db)]
    for row in result:
        if row.sicil_received_at.tzinfo is None:
            row.sicil_received_at = row.sicil_received_at.replace(tzinfo=timezone.utc)
    return result


@router.get("/review/completed/excel")
def download_completed(_: User = Depends(commission_only), db: Session = Depends(get_db)):
    return Response(completed_bytes(completed_applications(db)),
                    media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="tamamlanan_stajlar.xlsx"',
                             "Cache-Control": "no-store"})


# --- Akademik takvim ---

@router.get("/calendar", response_model=list[CalendarOut])
def list_calendar(_: User = Depends(current_user), db: Session = Depends(get_db)):
    return db.scalars(select(CalendarEntry).order_by(CalendarEntry.start)).all()


@router.get("/calendar/links")
def calendar_links(_: User = Depends(current_user), db: Session = Depends(get_db)):
    """Öğrenci İşlerinin sayfasındaki takvim bağlantıları (son denetimde okunan); boşsa arayüz kendi listesini gösterir."""
    return get_json(db, calendar_import.LINKS_KEY, [])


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
    return EndDateOut(end_date=end, earliest_summer_start=cal.earliest_summer_start(start.year, periods),
                      delivery=submission_policy.delivery_timing(start))
