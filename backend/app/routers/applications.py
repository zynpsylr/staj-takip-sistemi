from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session, object_session

from ..config import get_settings
from ..db import get_db
from ..models import (Application, DocKind, Document, InternshipKind, Notification, RequestKind, RequestStatus, Role, Status,
                      StatusEvent, StudentRequest, User)
from ..schemas import ApplicationIn, ApplicationOut, NotificationOut, RequestIn, ReviewIn
from ..security import current_user, student_only
from ..services import student_requests, submission_policy, workflow
from ..services.review import active_doc, fill_dates, load_periods, run_checks, save_upload

router = APIRouter(prefix="/api", tags=["öğrenci"])


def to_out(app: Application, *, show_sicil: bool = True) -> ApplicationOut:
    """show_sicil yalnızca komisyonun gördüğü çıktıda açıktır; büro gönderim durumu da ona özeldir."""
    out = ApplicationOut.model_validate(app)
    out.status_label = workflow.LABELS[app.status]
    if out.sicil_received_at and out.sicil_received_at.tzinfo is None:
        out.sicil_received_at = out.sicil_received_at.replace(tzinfo=timezone.utc)
    # Başvuru zamanı maddesi (13) listeden çıkarıldı; eski kayıtlarda da gösterilmez.
    if out.checks:
        out.checks = [c for c in out.checks if c.get("no") != 13]
    if show_sicil:
        out.bureau_state = workflow.bureau_state(app)
        report = student_requests.pending(app)
        if report and report.kind == RequestKind.RAPOR:
            periods = load_periods(object_session(app))
            shown = next(r for r in out.requests if r.id == report.id)
            shown.missed_days = student_requests.missed_days(app, report, periods)
            shown.suggested_end = student_requests.suggested_end(app, report, periods)
    else:
        out.documents = [d for d in out.documents if d.kind != DocKind.SICIL]
        if app.status in END_STATUSES:
            out.handover_deadline = submission_policy.handover_deadline(app.end_date, load_periods(object_session(app)))
    return out


def apply_fields(app: Application, body: ApplicationIn, user: User) -> None:
    for k, v in body.model_dump().items():
        setattr(app, k, v)
    if user.student_no:
        app.student_no = user.student_no  # numara okul e-postasından gelir, formda değiştirilemez
    if app.kind.value != "donem_ici":
        app.weekdays = None


EDITABLE = (Status.TASLAK, Status.DUZELTME_ISTENDI)


def own_app(db: Session, app_id: int, user: User, editable: bool = False) -> Application:
    app = db.get(Application, app_id)
    if app is None or app.student_id != user.id:
        raise HTTPException(404, "Başvuru bulunamadı")
    if editable and app.status not in EDITABLE:
        raise HTTPException(409, "Bu başvuru incelemede ya da onaylanmış; değiştirilemez")
    return app


@router.post("/applications", response_model=ApplicationOut, status_code=201)
def create_draft(body: ApplicationIn, user: User = Depends(student_only), db: Session = Depends(get_db)):
    """1. adım: EK-1 bilgileriyle taslak oluşturur. Öğrenci ardından formu yazdırıp imzalatır."""
    app = Application(student_id=user.id, status=Status.TASLAK)
    apply_fields(app, body, user)
    fill_dates(db, app)
    db.add(app)
    db.flush()
    workflow.record(db, app, Status.TASLAK, user, "Taslak oluşturuldu")
    db.commit()
    db.refresh(app)
    return to_out(app, show_sicil=False)


@router.put("/applications/{app_id}", response_model=ApplicationOut)
def update_draft(app_id: int, body: ApplicationIn, user: User = Depends(student_only),
                 db: Session = Depends(get_db)):
    """Taslağı ya da düzeltme istenen başvuruyu günceller (yeniden yazdırmak gerekir)."""
    app = own_app(db, app_id, user, editable=True)
    apply_fields(app, body, user)
    fill_dates(db, app)
    db.commit()
    db.refresh(app)
    return to_out(app, show_sicil=False)


REQUIRED_ON_SUBMIT = [
    ("ad soyad", "full_name"), ("T.C. kimlik no", "tc_no"), ("öğrenci numarası", "student_no"),
    ("telefon", "phone"), ("e-posta", "email"), ("doğum tarihi", "birth_date"),
    ("staj başlama tarihi", "start_date"), ("işyeri adı", "company_name"), ("işyeri telefonu", "company_contact_phone"),
    ("işyeri adresi", "company_address"), ("işveren/yetkili adı", "supervisor_name"),
]
STUDENT_UPLOADS = {"ek1": DocKind.EK1, "ek2": DocKind.EK2, "transkript": DocKind.TRANSKRIPT}
# Kapalı zarfla gelen sicil fişini yalnızca komisyon tarayıp saklayabilir.
END_UPLOADS = {"defter": DocKind.DEFTER}
# Öğrencinin "Staj" adımı: hoca onayından sonra defter yüklenebilir (onaylandi dahil)
UPLOAD_STATUSES = (Status.ONAYLANDI, Status.BUROYA_GONDERILDI, Status.IMZALI_BELGE_YUKLENDI, Status.DEFTER_BEKLENIYOR,
                   Status.DEFTER_DUZELTME_ISTENDI)
END_STATUSES = (Status.ONAYLANDI, Status.BUROYA_GONDERILDI, Status.IMZALI_BELGE_YUKLENDI, Status.DEFTER_BEKLENIYOR,
                Status.DEFTER_DUZELTME_ISTENDI)


@router.post("/applications/{app_id}/documents/{kind}", response_model=ApplicationOut)
def upload_document(app_id: int, kind: str, file: UploadFile = File(..., description="İmzalı belgenin taraması"),
                    user: User = Depends(student_only), db: Session = Depends(get_db)):
    """Öğrencinin yüklediği taramalar: imzalı EK-1/EK-1A, imzalı EK-2 (ücretliyse), transkript (dönem içi)."""
    if kind == "sicil":
        own_app(db, app_id, user)
        raise HTTPException(403, "Sicil fişi kapalı zarfla komisyona elden teslim edilir.")
    if kind in END_UPLOADS:
        app = own_app(db, app_id, user)
        if app.status not in UPLOAD_STATUSES:
            raise HTTPException(409, "Staj defteri, başvuru onaylandıktan sonra yüklenir")
        ensure_internship_ended(app)
        if file.content_type != "application/pdf":
            raise HTTPException(400, "Staj defteri tek bir PDF olmalıdır.")
        save_upload(db, app, END_UPLOADS[kind], file, user)
        db.commit()
        db.refresh(app)
        return to_out(app, show_sicil=False)
    if kind not in STUDENT_UPLOADS:
        raise HTTPException(404, "Bilinmeyen belge türü")
    app = own_app(db, app_id, user, editable=True)
    save_upload(db, app, STUDENT_UPLOADS[kind], file, user)
    db.commit()
    db.refresh(app)
    return to_out(app, show_sicil=False)


def ensure_internship_ended(app: Application) -> None:
    """Defter stajın bitimine 1 gün kala açılır. Hocanın düzeltme istediği defter her zaman yenilenebilir."""
    if app.status == Status.DEFTER_DUZELTME_ISTENDI or app.end_date is None:
        return
    opens = defter_opens(app.end_date)
    if submission_policy.today() < opens:
        raise HTTPException(409, f"Staj defteri {opens:%d.%m.%Y} tarihinden itibaren yüklenir.")


def defter_opens(end: date) -> date:
    return end - timedelta(days=1)


@router.post("/applications/{app_id}/submit", response_model=ApplicationOut)
def submit(app_id: int, body: ReviewIn | None = None, user: User = Depends(student_only), db: Session = Depends(get_db)):
    """Son adım: imzalı EK-1 yüklendiyse ön kontrolü çalıştırır ve komisyona gönderir.
    Düzeltmeden sonra öğrenci hocaya bir not bırakabilir; işlem geçmişinde görünür."""
    app = own_app(db, app_id, user, editable=True)
    if not any(d.kind == DocKind.EK1 and d.active for d in app.documents):
        raise HTTPException(400, "Önce imzalı ve kaşeli EK-1 formunu yükleyin")
    if app.paid and not all([app.tax_no, app.tax_office, app.bank_name, app.iban]):
        raise HTTPException(400, "Ücretli stajda EK-2 bilgileri (vergi no, vergi dairesi, banka, IBAN) gerekli")
    missing = [label for label, v in REQUIRED_ON_SUBMIT if not getattr(app, v)]
    if missing:
        raise HTTPException(400, "Eksik bilgi: " + ", ".join(missing))
    if app.paid and not active_doc(app, DocKind.EK2):
        raise HTTPException(400, "Ücretli stajda öğrenci ve firma tarafından imzalanmış EK-2 formunu yükleyin")
    if app.kind == InternshipKind.DONEM_ICI and not active_doc(app, DocKind.TRANSKRIPT):
        raise HTTPException(400, "Dönem içi stajda OBS'den alınan e-imzalı ya da ıslak imzalı transkripti yükleyin")
    applied_on = submission_policy.today()
    timing = submission_policy.delivery_timing(app.start_date, applied_on)
    if timing.state == "kapali":
        raise HTTPException(400, "Başvuru gönderilemez: staj başlangıcına en az 10 takvim günü kalmalı.")
    if app.kind == InternshipKind.YAZ and app.work_days != submission_policy.SUMMER_WORK_DAYS:
        raise HTTPException(400, "Yaz stajı tam 20 iş günü olmalıdır.")
    run_checks(db, app, applied_on)
    message = ((body.note if body else None) or "").strip()[:2000]
    if app.status == Status.DUZELTME_ISTENDI:
        note = f"Öğrenci notu: {message}" if message else "Öğrenci düzeltip yeniden gönderdi"
    else:
        note = None
    workflow.transition(db, app, Status.HOCA_INCELEMESINDE, user, note)
    app.submitted_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(app)
    return to_out(app, show_sicil=False)


@router.post("/applications/{app_id}/defter/submit", response_model=ApplicationOut)
def submit_defter(app_id: int, user: User = Depends(student_only), db: Session = Depends(get_db)):
    """Staj bitince: yüklenen defteri komisyonun incelemesine gönderir."""
    app = own_app(db, app_id, user)
    if app.status not in END_STATUSES:
        raise HTTPException(409, "Bu başvuru için şu an defter gönderilemez")
    if student_requests.pending(app):
        raise HTTPException(409, "Bekleyen talebin sonuçlanmadan defter gönderilemez.")
    ensure_internship_ended(app)
    # Sicil fişi kapalı zarfla elden de getirilebilir; hoca tarayıp kendisi yükler. Zorunlu olan defter.
    doc = active_doc(app, DocKind.DEFTER)
    if not doc:
        raise HTTPException(400, "Önce staj defterini yükleyin")
    if app.status == Status.DEFTER_DUZELTME_ISTENDI:
        event = next((e for e in reversed(app.events) if e.to_status == Status.DEFTER_DUZELTME_ISTENDI), None)
        if event:
            # SQLite zaman dilimi bilgisini saklamaz; iki tarih de UTC olarak yazılır.
            uploaded = doc.uploaded_at if doc.uploaded_at.tzinfo else doc.uploaded_at.replace(tzinfo=timezone.utc)
            requested = event.created_at if event.created_at.tzinfo else event.created_at.replace(tzinfo=timezone.utc)
            if uploaded <= requested:
                raise HTTPException(400, "Düzeltme isteğinden sonra yeni defter PDF’si yükleyin.")
    note = "Öğrenci defteri düzeltip yeniden gönderdi" if app.status == Status.DEFTER_DUZELTME_ISTENDI else None
    workflow.transition(db, app, Status.DEFTER_INCELEMEDE, user, note)
    db.commit()
    db.refresh(app)
    return to_out(app, show_sicil=False)


def open_request(db: Session, app: Application, kind: RequestKind, user: User, **fields) -> ApplicationOut:
    request = StudentRequest(application=app, kind=kind, status=RequestStatus.BEKLIYOR, **fields)
    db.add(request)
    name = student_requests.NAMES[kind]
    db.add(StatusEvent(application=app, from_status=app.status, to_status=app.status, actor_id=user.id,
                       note=f"{name} gönderildi"))
    # Rapor bir sağlık verisidir: gerekçe ve ayrıntı bildirime ya da e-postaya yazılmaz
    workflow.notify_commission(db, app, f"{workflow.app_title(app)} ({app.student_no}): {name.lower().replace('i̇', 'i')} "
                                        "gönderildi, incelemeni bekliyor.")
    db.commit()
    db.refresh(app)
    return to_out(app, show_sicil=False)


@router.post("/applications/{app_id}/requests", response_model=ApplicationOut, status_code=201)
def create_request(app_id: int, body: RequestIn, user: User = Depends(student_only), db: Session = Depends(get_db)):
    """Onaylanan staj için değişiklik ya da iptal talebi. Kararı komisyon verir; o zamana kadar staj aynen sürer."""
    app = own_app(db, app_id, user)
    if problem := student_requests.problem(app, body.kind):
        raise HTTPException(409, problem)
    return open_request(db, app, body.kind, user, reason=body.reason)


@router.post("/applications/{app_id}/reports", response_model=ApplicationOut, status_code=201)
def create_report(app_id: int, start: date = Form(...), end: date = Form(...), file: UploadFile = File(...),
                  user: User = Depends(student_only), db: Session = Depends(get_db)):
    """Staj sırasında alınan sağlık raporu: raporlu günler ve raporun dosyası."""
    app = own_app(db, app_id, user)
    if problem := student_requests.problem(app, RequestKind.RAPOR):
        raise HTTPException(409, problem)
    if end < start:
        raise HTTPException(400, "Raporun bitişi başlangıcından önce olamaz.")
    if start > app.end_date or end < app.start_date:
        raise HTTPException(400, "Rapor tarihleri staj tarihlerine denk gelmiyor.")
    if (end - start).days > 365:
        raise HTTPException(400, "Rapor tarihlerini kontrol et.")
    doc = save_upload(db, app, DocKind.RAPOR, file, user, replace=False)
    db.flush()
    return open_request(db, app, RequestKind.RAPOR, user, start=start, end=end, document_id=doc.id)


@router.delete("/applications/{app_id}/requests/{request_id}", response_model=ApplicationOut)
def withdraw_request(app_id: int, request_id: int, user: User = Depends(student_only), db: Session = Depends(get_db)):
    """Öğrenci, komisyon karar vermeden talebini geri çeker."""
    app = own_app(db, app_id, user)
    request = next((r for r in app.requests if r.id == request_id), None)
    if request is None:
        raise HTTPException(404, "Talep bulunamadı")
    if request.status != RequestStatus.BEKLIYOR:
        raise HTTPException(409, "Sonuçlanan talep geri çekilemez")
    request.status, request.resolved_at = RequestStatus.GERI_CEKILDI, datetime.now(timezone.utc)
    for d in app.documents:
        if d.id == request.document_id:
            d.active = False
    db.add(StatusEvent(application=app, from_status=app.status, to_status=app.status, actor_id=user.id,
                       note=f"{student_requests.NAMES[request.kind]} geri çekildi"))
    db.commit()
    db.refresh(app)
    return to_out(app, show_sicil=False)


@router.delete("/applications/{app_id}", status_code=204)
def delete_draft(app_id: int, user: User = Depends(student_only), db: Session = Depends(get_db)):
    app = own_app(db, app_id, user)
    if app.status != Status.TASLAK:
        raise HTTPException(409, "Yalnızca taslaklar silinebilir")
    db.delete(app)
    db.commit()


@router.get("/applications", response_model=list[ApplicationOut])
def my_applications(user: User = Depends(student_only), db: Session = Depends(get_db)):
    apps = db.scalars(select(Application).where(Application.student_id == user.id)
                      .order_by(Application.created_at.desc())).all()
    return [to_out(a, show_sicil=False) for a in apps]


@router.get("/applications/{app_id}", response_model=ApplicationOut)
def get_application(app_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    app = db.get(Application, app_id)
    if app is None or (user.role == Role.STUDENT and app.student_id != user.id):
        raise HTTPException(404, "Başvuru bulunamadı")
    return to_out(app, show_sicil=user.role == Role.COMMISSION)


@router.get("/documents/{doc_id}")
def download_document(doc_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    doc = db.get(Document, doc_id)
    if doc is None or (user.role == Role.STUDENT
                       and (doc.application.student_id != user.id or doc.kind == DocKind.SICIL)):
        raise HTTPException(404, "Belge bulunamadı")
    return FileResponse(doc.stored_path, media_type=doc.content_type, filename=doc.original_name)


@router.get("/notifications", response_model=list[NotificationOut])
def notifications(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return db.scalars(select(Notification).where(Notification.user_id == user.id)
                      .order_by(Notification.created_at.desc()).limit(50)).all()


@router.delete("/notifications/{note_id}", status_code=204)
def delete_notification(note_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    n = db.get(Notification, note_id)
    if n is None or n.user_id != user.id:
        raise HTTPException(404, "Bildirim bulunamadı")
    db.delete(n)
    db.commit()


@router.post("/notifications/read")
def mark_read(user: User = Depends(current_user), db: Session = Depends(get_db)):
    for n in db.scalars(select(Notification).where(Notification.user_id == user.id, Notification.read.is_(False))):
        n.read = True
    db.commit()
    return {"ok": True}
