from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Application, DocKind, Document, Notification, Role, Status, User
from ..schemas import ApplicationIn, ApplicationOut, NotificationOut
from ..security import current_user, student_only
from ..services import workflow
from ..services.review import fill_dates, run_checks, save_upload

router = APIRouter(prefix="/api", tags=["öğrenci"])


def to_out(app: Application) -> ApplicationOut:
    out = ApplicationOut.model_validate(app)
    out.status_label = workflow.LABELS[app.status]
    return out


def parse(data: str) -> ApplicationIn:
    try:
        return ApplicationIn.model_validate_json(data)
    except ValidationError as e:
        raise HTTPException(422, e.errors(include_url=False, include_context=False))


def apply_fields(app: Application, body: ApplicationIn) -> None:
    for k, v in body.model_dump().items():
        setattr(app, k, v)
    if app.kind.value != "donem_ici":
        app.weekdays = None


@router.post("/applications", response_model=ApplicationOut, status_code=201)
def create_application(
    data: str = Form(..., description="ApplicationIn JSON"),
    ek1: UploadFile = File(..., description="İmzalı ve kaşeli EK-1 / EK-1A taraması"),
    ek2: UploadFile | None = File(None, description="Ücretli stajda EK-2"),
    user: User = Depends(student_only),
    db: Session = Depends(get_db),
):
    body = parse(data)
    if body.paid and ek2 is None:
        raise HTTPException(400, "Ücretli stajda EK-2 formu yüklenmelidir")
    app = Application(student_id=user.id, status=Status.HOCA_INCELEMESINDE)
    apply_fields(app, body)
    fill_dates(db, app)
    db.add(app)
    db.flush()
    save_upload(db, app, DocKind.EK1, ek1, user)
    if ek2 is not None:
        save_upload(db, app, DocKind.EK2, ek2, user)
    db.flush()
    run_checks(db, app)
    workflow.record(db, app, Status.HOCA_INCELEMESINDE, user)
    db.commit()
    db.refresh(app)
    return to_out(app)


@router.put("/applications/{app_id}", response_model=ApplicationOut)
def resubmit_application(
    app_id: int,
    data: str = Form(...),
    ek1: UploadFile | None = File(None),
    ek2: UploadFile | None = File(None),
    user: User = Depends(student_only),
    db: Session = Depends(get_db),
):
    """Düzeltme istenen başvuruyu güncelleyip yeniden incelemeye gönderir."""
    app = db.get(Application, app_id)
    if app is None or app.student_id != user.id:
        raise HTTPException(404, "Başvuru bulunamadı")
    if app.status != Status.DUZELTME_ISTENDI:
        raise HTTPException(409, "Yalnızca düzeltme istenen başvurular güncellenebilir")
    body = parse(data)
    apply_fields(app, body)
    fill_dates(db, app)
    if ek1 is not None:
        save_upload(db, app, DocKind.EK1, ek1, user)
    if ek2 is not None:
        save_upload(db, app, DocKind.EK2, ek2, user)
    db.flush()
    run_checks(db, app)
    workflow.transition(db, app, Status.HOCA_INCELEMESINDE, user, "Öğrenci düzeltip yeniden gönderdi")
    db.commit()
    db.refresh(app)
    return to_out(app)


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


@router.post("/notifications/read")
def mark_read(user: User = Depends(current_user), db: Session = Depends(get_db)):
    for n in db.scalars(select(Notification).where(Notification.user_id == user.id, Notification.read.is_(False))):
        n.read = True
    db.commit()
    return {"ok": True}
