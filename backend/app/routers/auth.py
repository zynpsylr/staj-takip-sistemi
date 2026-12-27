import logging
import secrets
import smtplib
import threading
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..models import Role, User
from ..schemas import RegisterIn, TokenOut, UserOut
from ..security import create_token, current_user, hash_password, verify_password
from ..seed import DEMO_ACCOUNTS, DEMO_PASSWORD
from ..seed import number_in_email
from ..services.mail import account_mail_enabled, demo_can_mail, mail_mode, send_account_mail

router = APIRouter(prefix="/api/auth", tags=["giriş"])
log = logging.getLogger(__name__)


RESEND_WAIT = timedelta(minutes=1)
RESET_VALID = timedelta(hours=1)


def _send(user: User, subject: str, text: str) -> bool:
    """E-posta gönderilemezse işlem bozulmaz; kullanıcı tekrar gönderebilir."""
    try:
        send_account_mail(user.email, subject, text)
    except (smtplib.SMTPException, OSError):
        log.warning("Hesap e-postası gönderilemedi", exc_info=True)
        return False
    user.mail_sent_at = datetime.now(timezone.utc)
    return True


def _greeting(user: User) -> str:
    # Demoda adı herkes yazabilir; başkasının adresine serbest metin göndermek için kullanılamasın
    return "Merhaba" if get_settings().public_demo else f"Merhaba {user.full_name}"


def verify_link(user: User) -> str:
    return f"{get_settings().public_url}/dogrula?token={user.verify_token}"


def _verify_mail(user: User) -> bool:
    user.verify_token = secrets.token_urlsafe(24)
    link = verify_link(user)
    return _send(user, "Staj sistemi: e-posta doğrulama",
                 f"{_greeting(user)},\n\nHesabınızı etkinleştirmek için bağlantıya tıklayın:\n{link}\n")


def _recent(user: User) -> bool:
    sent = user.mail_sent_at
    if sent is None:
        return False
    sent = sent if sent.tzinfo else sent.replace(tzinfo=timezone.utc)
    return datetime.now(timezone.utc) - sent < RESEND_WAIT


CHECK_JUNK = "Birkaç dakika içinde gelmezse gereksiz (spam) klasörüne bak."
SENT = f"Doğrulama bağlantısı okul e-postana gönderildi. {CHECK_JUNK}"
NOT_SENT = "Hesap oluşturuldu ama doğrulama e-postası gönderilemedi. Biraz sonra giriş sayfasından tekrar gönder."
DEMO_VERIFY = "Doğrulama e-postası gönderilemedi. Hesabını aşağıdaki bağlantıyla doğrulayabilirsin."
DEMO_NO_RESEND = "E-posta şu an gönderilemedi. Aynı adresle yeniden kayıt olursan doğrulama bağlantısı ekranda görünür."
DEMO_NO_RESET = "Bu adres için demoda şifre yenileme e-postası gönderilmez. Giriş sayfasındaki hazır hesapları kullanabilirsin."


# Aynı adresin eşzamanlı kayıtları sırayla işlenir (adres, kilitlerden birine düşer)
_register_locks = [threading.Lock() for _ in range(64)]


@router.post("/register", status_code=201)
def register(body: RegisterIn, db: Session = Depends(get_db)):
    with _register_locks[hash(body.email.lower()) % len(_register_locks)]:
        return _register(body, db)


def _register(body: RegisterIn, db: Session) -> dict:
    s = get_settings()
    email = body.email.lower()
    domain = email.split("@")[1]
    student_no = None
    if email in s.commission_email_set:
        role = Role.COMMISSION
    elif domain == s.student_email_domain:
        role = Role.STUDENT
        if number_in_email(email):
            student_no = number_in_email(email)  # numara adresten gelir, formda değiştirilemez
        elif s.student_email_number_required:
            raise HTTPException(400, f"Öğrenci numaralı okul e-postanla kayıt ol (ör. 202313709074@{s.student_email_domain}).")
        else:
            student_no = body.student_no
    else:
        raise HTTPException(400, f"Yalnızca @{s.student_email_domain} uzantılı okul e-postasıyla kayıt olunabilir")
    user = db.scalar(select(User).where(User.email == email))
    if user is not None and user.email_verified:
        raise HTTPException(409, "Bu e-posta ile kayıtlı bir hesap var")
    if user is not None and _recent(user) and verify_password(body.password, user.password_hash):
        return {"message": SENT, "sent": True}  # düğmeye iki kez basıldı: az önce gönderilen bağlantı geçerli kalır
    if user is None:
        user = User(email=email, role=role)
        db.add(user)
    # Doğrulanmamış kayıt yeniden yapılırsa yenisi geçerli olur: adresi başkası "tutamaz"
    user.password_hash, user.full_name, user.role, user.student_no = hash_password(body.password), body.full_name, role, student_no
    try:
        db.commit()  # e-postadan önce: kaydedilemeyen hesaba e-posta gitmesin
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Bu adres için kayıt şu an işleniyor. Biraz sonra tekrar dene.") from None
    sent = _verify_mail(user)
    db.commit()
    if s.public_demo and not sent:
        return {"message": DEMO_VERIFY, "sent": False, "verify_url": verify_link(user)}
    return {"message": SENT if sent else NOT_SENT, "sent": sent}


class EmailIn(BaseModel):
    email: EmailStr


@router.post("/resend-verification")
def resend_verification(body: EmailIn, db: Session = Depends(get_db)):
    """Doğrulama bağlantısını yeniden gönderir. Adresin kayıtlı olup olmadığı söylenmez."""
    if not account_mail_enabled():
        return {"message": DEMO_NO_RESEND}
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    if user is not None and not user.email_verified:
        if _recent(user):
            raise HTTPException(429, "Az önce gönderildi. Bir dakika sonra tekrar dene.")
        if not _verify_mail(user):
            db.rollback()
            if get_settings().public_demo:
                return {"message": DEMO_NO_RESEND}
            raise HTTPException(502, "E-posta şu an gönderilemedi. Biraz sonra tekrar dene.")
        db.commit()
    return {"message": f"Hesap doğrulanmamışsa bağlantı e-posta adresine gönderildi. {CHECK_JUNK}"}


@router.post("/forgot-password")
def forgot_password(body: EmailIn, db: Session = Depends(get_db)):
    """Şifre yenileme bağlantısı (1 saat geçerli). Adresin kayıtlı olup olmadığı söylenmez."""
    if get_settings().public_demo and not (account_mail_enabled() and demo_can_mail(body.email)):
        return {"message": DEMO_NO_RESET}
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    if user is not None:
        if _recent(user):
            raise HTTPException(429, "Az önce gönderildi. Bir dakika sonra tekrar dene.")
        user.reset_token = secrets.token_urlsafe(24)
        user.reset_expires = datetime.now(timezone.utc) + RESET_VALID
        link = f"{get_settings().public_url}/sifre-yenile?token={user.reset_token}"
        if not _send(user, "Staj sistemi: şifre yenileme",
                     f"{_greeting(user)},\n\nYeni şifre belirlemek için bağlantıya tıklayın (1 saat geçerli):\n"
                     f"{link}\n\nBu isteği siz yapmadıysanız bu e-postayı dikkate almayın.\n"):
            db.rollback()
            raise HTTPException(502, "E-posta şu an gönderilemedi. Biraz sonra tekrar dene.")
        db.commit()
    return {"message": f"Bu adresle bir hesap varsa şifre yenileme bağlantısı gönderildi. {CHECK_JUNK}"}


class ResetIn(BaseModel):
    token: str
    password: str = Field(min_length=8)


@router.post("/reset-password")
def reset_password(body: ResetIn, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.reset_token == body.token)) if body.token else None
    expires = user.reset_expires if user else None
    if expires is not None and expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if user is None or expires is None or expires < datetime.now(timezone.utc):
        raise HTTPException(400, "Bağlantı geçersiz ya da süresi dolmuş. Yeniden şifre yenileme iste.")
    user.password_hash = hash_password(body.password)
    user.reset_token, user.reset_expires = None, None
    user.email_verified, user.verify_token = True, None  # bağlantı adrese geldiği için adres de doğrulanmış olur
    db.commit()
    return {"message": "Şifren değişti, giriş yapabilirsin."}


@router.get("/mail-mode")
def mail_mode_info():
    """Arayüzdeki test modu etiketi için. Giriş istemez; bu yüzden test adresini söylemez."""
    return {"mode": mail_mode()}


@router.post("/verify")
def verify(token: str, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.verify_token == token)) if token else None
    if user is None:
        raise HTTPException(400, "Doğrulama bağlantısı geçersiz. Giriş sayfasından yenisini iste.")
    user.email_verified, user.verify_token = True, None
    db.commit()
    return {"message": "E-posta doğrulandı, giriş yapabilirsiniz."}


@router.post("/login", response_model=TokenOut)
def login(form: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == form.username.lower()))
    if user is None or not verify_password(form.password, user.password_hash):
        raise HTTPException(401, "E-posta veya şifre hatalı")
    if not user.email_verified:
        raise HTTPException(403, "Önce e-posta adresinizi doğrulayın")
    return TokenOut(access_token=create_token(user))


class DevLoginIn(BaseModel):
    role: Literal["student", "commission"]


DEV_LOGIN_EMAILS = {
    "student": ["ogrenci@ogr.balikesir.edu.tr", "test@ogr.balikesir.edu.tr"],
    "commission": ["hoca@balikesir.edu.tr"],
}


@router.post("/dev-login", response_model=TokenOut)
def dev_login(body: DevLoginIn, db: Session = Depends(get_db)):
    """Geliştirme için şifresiz giriş. DEMO_MODE kapalıyken (gerçek kullanım) yoktur: 404 döner."""
    if not get_settings().demo_mode:
        raise HTTPException(404, "Not Found")
    users = select(User).where(User.role == Role(body.role), User.email_verified.is_(True))
    preferred = (db.scalar(users.where(User.email == email)) for email in DEV_LOGIN_EMAILS[body.role])
    user = next(filter(None, preferred), None) or db.scalar(users.order_by(User.id).limit(1))
    if user is None:
        raise HTTPException(409, "Bu rolde doğrulanmış hesap yok")
    return TokenOut(access_token=create_token(user))


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(current_user)):
    return user


@router.get("/demo")
def demo_accounts():
    """Giriş sayfasındaki tek tıkla giriş düğmeleri için demo hesapları (yalnızca DEMO_MODE açıkken)."""
    if not get_settings().demo_mode:
        return {"enabled": False, "accounts": []}
    return {"enabled": True, "public": get_settings().public_demo, "mail": account_mail_enabled(),
            "accounts": [{"label": label, "email": email, "password": DEMO_PASSWORD}
                                          for label, email, *_ in DEMO_ACCOUNTS]}
