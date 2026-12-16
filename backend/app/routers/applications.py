from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Application, DocKind, Document, InternshipKind, Notification, Role, Status, User
from ..schemas import ApplicationIn, ApplicationOut, NotificationOut
from ..security import current_user, student_only
from ..services import workflow
from ..services.review import active_doc, fill_dates, run_checks, save_upload

router = APIRouter(prefix="/api", tags=["öğrenci"])


def to_out(app: Application) -> ApplicationOut:
    out = ApplicationOut.model_validate(app)
    out.status_label = workflow.LABELS[app.status]
    return out


def apply_fields(app: Application, body: ApplicationIn) -> None:
    for k, v in body.model_dump().items():
        setattr(app, k, v)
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
    apply_fields(app, body)
    fill_dates(db, app)
    db.add(app)
    db.flush()
    workflow.record(db, app, Status.TASLAK, user, "Taslak oluşturuldu")
    db.commit()
    db.refresh(app)
    return to_out(app)


@router.put("/applications/{app_id}", response_model=ApplicationOut)
def update_draft(app_id: int, body: ApplicationIn, user: User = Depends(student_only),
                 db: Session = Depends(get_db)):
    """Taslağı ya da düzeltme istenen başvuruyu günceller (yeniden yazdırmak gerekir)."""
    app = own_app(db, app_id, user, editable=True)
    apply_fields(app, body)
    fill_dates(db, app)
    db.commit()
    db.refresh(app)
    return to_out(app)


REQUIRED_ON_SUBMIT = [
    ("ad soyad", "full_name"), ("T.C. kimlik no", "tc_no"), ("öğrenci numarası", "student_no"),
    ("telefon", "phone"), ("işyeri adı", "company_name"), ("işyeri telefonu", "company_contact_phone"),
    ("işyeri adresi", "company_address"), ("işveren/yetkili adı", "supervisor_name"),
]
STUDENT_UPLOADS = {"ek1": DocKind.EK1, "ek2": DocKind.EK2, "transkript": DocKind.TRANSKRIPT}
# Staj bittikten sonra: staj defteri (PDF) ve işyerinin doldurduğu sicil fişinin taraması
END_UPLOADS = {"defter": DocKind.DEFTER, "sicil": DocKind.SICIL}
END_STATUSES = (Status.IMZALI_BELGE_YUKLENDI, Status.DEFTER_BEKLENIYOR, Status.DEFTER_DUZELTME_ISTENDI)


@router.post("/applications/{app_id}/documents/{kind}", response_model=ApplicationOut)
def upload_document(app_id: int, kind: str, file: UploadFile = File(..., description="İmzalı belgenin taraması"),
                    user: User = Depends(student_only), db: Session = Depends(get_db)):
    """Öğrencinin yüklediği taramalar: imzalı EK-1/EK-1A, imzalı EK-2 (ücretliyse), transkript (dönem içi)."""
    if kind in END_UPLOADS:
        app = own_app(db, app_id, user)
        if app.status not in END_STATUSES:
            raise HTTPException(409, "Staj defteri ve sicil fişi, komisyon imzalı belgeyi yükledikten sonra yüklenir")
        save_upload(db, app, END_UPLOADS[kind], file, user)
        db.commit()
        db.refresh(app)
        return to_out(app)
    if kind not in STUDENT_UPLOADS:
        raise HTTPException(404, "Bilinmeyen belge türü")
    app = own_app(db, app_id, user, editable=True)
    save_upload(db, app, STUDENT_UPLOADS[kind], file, user)
    db.commit()
    db.refresh(app)
    return to_out(app)


@router.post("/applications/{app_id}/submit", response_model=ApplicationOut)
def submit(app_id: int, user: User = Depends(student_only), db: Session = Depends(get_db)):
    """Son adım: imzalı EK-1 yüklendiyse ön kontrolü çalıştırır ve komisyona gönderir."""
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
    run_checks(db, app)
    note = "Öğrenci düzeltip yeniden gönderdi" if app.status == Status.DUZELTME_ISTENDI else None
    workflow.transition(db, app, Status.HOCA_INCELEMESINDE, user, note)
    app.submitted_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(app)
    return to_out(app)


@router.post("/applications/{app_id}/defter/submit", response_model=ApplicationOut)
def submit_defter(app_id: int, user: User = Depends(student_only), db: Session = Depends(get_db)):
    """Staj bitince: yüklenen defter ve sicil fişini komisyonun incelemesine gönderir."""
    app = own_app(db, app_id, user)
    if app.status not in END_STATUSES:
        raise HTTPException(409, "Bu başvuru için şu an defter gönderilemez")
    missing = [label for k, label in ((DocKind.DEFTER, "staj defteri"), (DocKind.SICIL, "sicil fişi"))
               if not active_doc(app, k)]
    if missing:
        raise HTTPException(400, "Önce yükleyin: " + ", ".join(missing))
    note = "Öğrenci defteri düzeltip yeniden gönderdi" if app.status == Status.DEFTER_DUZELTME_ISTENDI else None
    workflow.transition(db, app, Status.DEFTER_INCELEMEDE, user, note)
    db.commit()
    db.refresh(app)
    return to_out(app)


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
    return [to_out(a) for a in apps]


@router.get("/applications/{app_id}", response_model=ApplicationOut)
def get_application(app_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    app = db.get(Application, app_id)
    if app is None or (user.role == Role.STUDENT and app.student_id != user.id):
        raise HTTPException(404, "Başvuru bulunamadı")
    return to_out(app)


@router.get("/documents/{doc_id}")
def download_document(doc_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    doc = db.get(Document, doc_id)
    if doc is None or (user.role == Role.STUDENT and doc.application.student_id != user.id):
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
