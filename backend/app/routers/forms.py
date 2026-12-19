"""Resmi formlar: boş halleri ve öğrencinin bilgileriyle doldurulmuş PDF'leri."""
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, EmailStr
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Application, InternshipKind, Role, Status, User
from ..security import current_user, student_only
from ..services.excel import EK3_COLUMNS, ek3_bytes, ek3_row
from ..services.forms import LAYOUT_KINDS, fill_ek1, fill_ek2, layout, template_path
from ..services.mail import send_mail

router = APIRouter(prefix="/api", tags=["formlar"])

BLANK = {"ek1": "EK-1_Zorunlu_Yaz_Staji_Kabul_Formu.pdf", "ek1a": "EK-1A_Donem_Ici_Staj_Kabul_Formu.pdf",
         "ek2": "EK-2_Issizlik_Fonu_Katkisi_Bilgi_Formu.pdf"}
COUNTED = {Status.ONAYLANDI, Status.BUROYA_GONDERILDI, Status.IMZALI_BELGE_YUKLENDI, Status.DEFTER_BEKLENIYOR,
           Status.DEFTER_INCELEMEDE, Status.DEFTER_DUZELTME_ISTENDI, Status.STAJ_ONAYLANDI, Status.AKTARILDI}


XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


class SendIn(BaseModel):
    to: EmailStr
    note: str | None = None


@router.get("/forms/blank/{kind}")
def blank_form(kind: str, _: User = Depends(current_user)):
    """Boş resmi form: elle ya da bilgisayarda doldurmak isteyenler için."""
    if kind not in BLANK:
        raise HTTPException(404, "Bilinmeyen form")
    return FileResponse(template_path(kind), media_type="application/pdf", filename=BLANK[kind])


@router.get("/forms/layout/{kind}")
def form_layout(kind: str, _: User = Depends(current_user)):
    """Resmi formdaki doldurulacak kutuların konumları (ekranda PDF'in üzerine giriş alanı koymak için)."""
    if kind not in LAYOUT_KINDS:
        raise HTTPException(404, "Bilinmeyen form")
    return layout(kind)


@router.get("/forms/ek3/columns")
def ek3_columns(_: User = Depends(current_user)):
    return EK3_COLUMNS


def _app(db: Session, app_id: int, user: User) -> Application:
    app = db.get(Application, app_id)
    if app is None or (user.role == Role.STUDENT and app.student_id != user.id):
        raise HTTPException(404, "Başvuru bulunamadı")
    return app


def _previous(db: Session, app: Application) -> str:
    others = db.scalars(select(Application).where(Application.student_id == app.student_id,
                                                  Application.id != app.id)).all()
    done = [o for o in others if o.status in COUNTED]
    if not done:
        return "Yok"
    return ", ".join(f"{o.work_days:g} gün ({'yaz' if o.kind == InternshipKind.YAZ else 'dönem içi'})" for o in done)


def _render(db: Session, app: Application, form: str) -> tuple[str, bytes]:
    if form == "ek1":
        name = "EK-1" if app.kind == InternshipKind.YAZ else "EK-1A"
        return f"{name}_{app.student_no}.pdf", fill_ek1(app, _previous(db, app))
    if form == "ek2":
        return f"EK-2_{app.student_no}.pdf", fill_ek2(app)
    if form == "ek3":
        return f"EK-3_{app.student_no}.xlsx", ek3_bytes([app])
    raise HTTPException(404, "Bilinmeyen form")


@router.get("/applications/{app_id}/ek3")
def ek3_preview(app_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Öğrencinin doldurduğu EK-3 satırı; sayfada tablo olarak göstermek için."""
    row = ek3_row(1, _app(db, app_id, user))
    return [{"label": c, "value": "" if v is None else str(v)} for c, v in zip(EK3_COLUMNS, row) if c != "Sıra No"]


@router.get("/applications/{app_id}/forms/{form}")
def filled_form(app_id: int, form: str, download: bool = False, user: User = Depends(current_user),
                db: Session = Depends(get_db)):
    """Öğrencinin bilgileriyle doldurulmuş resmi form. İmza ve kaşe alanları boş kalır."""
    name, data = _render(db, _app(db, app_id, user), form)
    disposition = "attachment" if download else "inline"
    mime = XLSX if form == "ek3" else "application/pdf"
    return Response(data, media_type=mime,
                    headers={"Content-Disposition": f'{disposition}; filename="{name}"'})


@router.post("/applications/{app_id}/forms/{form}/send")
def send_form(app_id: int, form: str, body: SendIn, user: User = Depends(student_only),
              db: Session = Depends(get_db)):
    """Doldurulmuş formu staj yapılacak yere e-postayla gönderir (imzalatmak için)."""
    app = _app(db, app_id, user)
    if app.start_date is None:
        raise HTTPException(400, "Önce staj başlama tarihini girin")
    name, data = _render(db, app, form)
    title = "Zorunlu Staj Kabul Formu" if form == "ek1" else "Staj Ücretlerine İşsizlik Fonu Katkısı Bilgi Formu"
    text = (f"Merhaba,\n\nBalıkesir Üniversitesi Bilgisayar Mühendisliği öğrencisi {app.full_name}, "
            f"{app.start_date:%d.%m.%Y} tarihinde başlayacak zorunlu stajı için doldurduğu {title} belgesini "
            "ekte gönderiyor. Formu kontrol edip işyeri bölümünü imzalayıp kaşeledikten sonra öğrenciye "
            f"iletebilirsiniz.\n\nÖğrenci iletişim: {app.email} / {app.phone}\n")
    if body.note:
        text += f"\nÖğrencinin notu:\n{body.note}\n"
    if form == "ek3":
        raise HTTPException(400, "EK-3 işyerine gönderilmez; komisyon staj bürosuna toplu gönderir")
    send_mail(str(body.to), f"{title} - {app.full_name}", text, [(name, data, "application/pdf")], reply_to=app.email)
    return {"sent_to": str(body.to)}
