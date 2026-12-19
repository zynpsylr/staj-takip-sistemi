import secrets
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..models import Role, User
from ..schemas import RegisterIn, TokenOut, UserOut
from ..security import create_token, current_user, hash_password, verify_password
from ..seed import DEMO_ACCOUNTS, DEMO_PASSWORD
from ..services.mail import send_mail

router = APIRouter(prefix="/api/auth", tags=["giriş"])


@router.post("/register", status_code=201)
def register(body: RegisterIn, db: Session = Depends(get_db)):
    s = get_settings()
    email = body.email.lower()
    domain = email.split("@")[1]
    if email in s.commission_email_set:
        role = Role.COMMISSION
    elif domain == s.student_email_domain:
        role = Role.STUDENT
    else:
        raise HTTPException(400, f"Yalnızca @{s.student_email_domain} uzantılı okul e-postasıyla kayıt olunabilir")
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(409, "Bu e-posta ile kayıtlı bir hesap var")
    token = secrets.token_urlsafe(24)
    user = User(email=email, password_hash=hash_password(body.password), full_name=body.full_name,
                role=role, student_no=body.student_no, verify_token=token)
    db.add(user)
    db.commit()
    link = f"{s.public_url}/dogrula?token={token}"
    send_mail(email, "Staj sistemi: e-posta doğrulama",
              f"Merhaba {body.full_name},\n\nHesabınızı etkinleştirmek için bağlantıya tıklayın:\n{link}\n")
    return {"message": "Doğrulama bağlantısı e-posta adresinize gönderildi."}


@router.post("/verify")
def verify(token: str, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.verify_token == token))
    if user is None:
        raise HTTPException(400, "Doğrulama bağlantısı geçersiz")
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
    return {"enabled": True, "accounts": [{"label": label, "email": email, "password": DEMO_PASSWORD}
                                          for label, email, *_ in DEMO_ACCOUNTS]}
