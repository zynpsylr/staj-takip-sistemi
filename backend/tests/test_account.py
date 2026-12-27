"""Hesap: numaralı okul adresi, şifremi unuttum, doğrulamayı tekrar gönderme, e-posta hataları ve test modu."""

import re
import smtplib
from datetime import datetime, timedelta, timezone
from email import policy
from email.parser import BytesParser

import pytest

from app.config import get_settings
from app.db import SessionLocal
from app.models import User
from conftest import OUTBOX, latest_verify_token, login
from test_flow import FORM, apply

NO = "202313709074"
EMAIL = f"{NO}@ogr.balikesir.edu.tr"


@pytest.fixture()
def numbered(monkeypatch):
    monkeypatch.setattr(get_settings(), "student_email_number_required", True)


def fail(*args, **kwargs):
    raise smtplib.SMTPConnectError(421, "gizli ayrinti")


def new_mails(before):
    return [BytesParser(policy=policy.default).parsebytes(p.read_bytes()) for p in set(OUTBOX.glob("*.eml")) - before]


def token_in(mail, name):
    return re.search(rf"{name}\?token=([\w-]+)", mail.get_body(("plain",)).get_content()).group(1)


def register(client, email=EMAIL, password="sifre12345", **extra):
    return client.post("/api/auth/register", json={"email": email, "password": password, "full_name": "Ayşe Yılmaz", **extra})


def test_student_number_comes_from_school_email(client, numbered):
    r = register(client, "ayse.yilmaz@ogr.balikesir.edu.tr")
    assert r.status_code == 400 and "202313709074@" in r.json()["detail"]

    # Formdan gelen numara dikkate alınmaz
    assert register(client, student_no="209999999999").status_code == 201
    student = login_existing(client)
    assert client.get("/api/auth/me", headers=student).json()["student_no"] == NO

    # Başvuruda başka numara yazılsa da adresdeki numara kaydedilir
    app = apply(client, student, uploads=("ek1",), email=EMAIL, student_no="111").json()
    assert app["student_no"] == NO
    r = client.put(f"/api/applications/{app['id']}", headers=student, json={**FORM, "student_no": "222"})
    assert r.status_code in (200, 409)
    assert client.get(f"/api/applications/{app['id']}", headers=student).json()["student_no"] == NO

    # Hoca adresi numara istemez
    assert register(client, "hoca@balikesir.edu.tr").status_code == 201


def login_existing(client, email=EMAIL, password="sifre12345"):
    assert client.post("/api/auth/verify", params={"token": latest_verify_token()}).status_code == 200
    r = client.post("/api/auth/login", data={"username": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_old_records_get_number_from_email(client):
    from app.seed import sync_student_numbers
    with SessionLocal() as db:
        db.add_all([User(email=EMAIL, password_hash="x", full_name="A", role="student", student_no="209999999999"),
                    User(email="ogrenci@ogr.balikesir.edu.tr", password_hash="x", full_name="B", role="student",
                         student_no="202113709001")])
        db.commit()
        sync_student_numbers(db)
        nos = {u.email: u.student_no for u in db.query(User)}
    assert nos == {EMAIL: NO, "ogrenci@ogr.balikesir.edu.tr": "202113709001"}  # demo hesabı olduğu gibi


def test_failed_verification_mail_does_not_lock_registration(client, numbered, monkeypatch):
    from app.routers import auth
    with monkeypatch.context() as m:
        m.setattr(auth, "send_mail", fail)
        r = register(client)
    assert r.status_code == 201 and r.json()["sent"] is False and "gizli" not in r.text
    assert client.post("/api/auth/login", data={"username": EMAIL, "password": "sifre12345"}).status_code == 403

    # Doğrulanmamış adresle yeniden kayıt olunabilir; son şifre geçerli olur
    assert register(client, password="yenisifre123").json()["sent"] is True
    login_existing(client, password="yenisifre123")
    assert register(client).status_code == 409  # doğrulandıktan sonra kayıt kapanır


def test_resend_verification(client, numbered):
    assert register(client).status_code == 201
    first = latest_verify_token()
    with SessionLocal() as db:  # bir dakika beklemiş gibi
        db.query(User).update({User.mail_sent_at: datetime.now(timezone.utc) - timedelta(minutes=2)})
        db.commit()
    r = client.post("/api/auth/resend-verification", json={"email": EMAIL})
    assert r.status_code == 200
    second = latest_verify_token()
    assert second != first
    assert client.post("/api/auth/verify", params={"token": first}).status_code == 400  # eski bağlantı geçmez
    assert client.post("/api/auth/resend-verification", json={"email": EMAIL}).status_code == 429  # hemen tekrar olmaz
    assert client.post("/api/auth/verify", params={"token": second}).status_code == 200

    # Kayıtlı olmayan ya da doğrulanmış adres için aynı cevap, e-posta gitmez
    before = set(OUTBOX.glob("*.eml"))
    for email in (EMAIL, "yok@ogr.balikesir.edu.tr"):
        assert client.post("/api/auth/resend-verification", json={"email": email}).status_code == 200
    assert not new_mails(before)


def test_forgot_and_reset_password(client, monkeypatch):
    login(client, "ali@ogr.balikesir.edu.tr")
    assert client.post("/api/auth/forgot-password", json={"email": "ali@ogr.balikesir.edu.tr"}).status_code == 429
    with SessionLocal() as db:  # kayıt e-postasından bu yana bir dakika geçmiş gibi
        db.query(User).update({User.mail_sent_at: None})
        db.commit()
    before = set(OUTBOX.glob("*.eml"))
    assert client.post("/api/auth/forgot-password", json={"email": "yok@ogr.balikesir.edu.tr"}).status_code == 200
    assert not new_mails(before)
    assert client.post("/api/auth/forgot-password", json={"email": "Ali@ogr.balikesir.edu.tr"}).status_code == 200
    [mail] = new_mails(before)
    assert str(mail["To"]) == "ali@ogr.balikesir.edu.tr" and "/sifre-yenile?token=" in mail.get_body(("plain",)).get_content()
    token = token_in(mail, "sifre-yenile")

    assert client.post("/api/auth/reset-password", json={"token": "yanlis", "password": "yenisifre1"}).status_code == 400
    assert client.post("/api/auth/reset-password", json={"token": token, "password": "kisa"}).status_code == 422
    assert client.post("/api/auth/reset-password", json={"token": token, "password": "yenisifre1"}).status_code == 200
    assert client.post("/api/auth/reset-password", json={"token": token, "password": "yenisifre2"}).status_code == 400
    assert client.post("/api/auth/login", data={"username": "ali@ogr.balikesir.edu.tr", "password": "sifre12345"}).status_code == 401
    assert client.post("/api/auth/login", data={"username": "ali@ogr.balikesir.edu.tr", "password": "yenisifre1"}).status_code == 200

    # Süresi dolan bağlantı geçmez; gönderilemeyen e-posta için bağlantı oluşmaz
    with SessionLocal() as db:
        db.query(User).update({User.mail_sent_at: None})
        db.commit()
    from app.routers import auth
    with monkeypatch.context() as m:
        m.setattr(auth, "send_mail", fail)
        r = client.post("/api/auth/forgot-password", json={"email": "ali@ogr.balikesir.edu.tr"})
    assert r.status_code == 502 and "gizli" not in r.text
    before = set(OUTBOX.glob("*.eml"))
    client.post("/api/auth/forgot-password", json={"email": "ali@ogr.balikesir.edu.tr"})
    token = token_in(new_mails(before)[0], "sifre-yenile")
    with SessionLocal() as db:
        db.query(User).update({User.reset_expires: datetime.now(timezone.utc) - timedelta(minutes=1)})
        db.commit()
    assert client.post("/api/auth/reset-password", json={"token": token, "password": "yenisifre3"}).status_code == 400


def test_reset_link_also_verifies_email(client, numbered):
    register(client)
    with SessionLocal() as db:
        db.query(User).update({User.mail_sent_at: None})
        db.commit()
    before = set(OUTBOX.glob("*.eml"))
    client.post("/api/auth/forgot-password", json={"email": EMAIL})
    token = token_in(new_mails(before)[0], "sifre-yenile")
    assert client.post("/api/auth/reset-password", json={"token": token, "password": "yenisifre1"}).status_code == 200
    assert client.post("/api/auth/login", data={"username": EMAIL, "password": "yenisifre1"}).status_code == 200


def test_student_submission_survives_mail_failure(client, monkeypatch):
    from app.services import mail, submission_policy
    from datetime import date
    student = login(client, "veli@ogr.balikesir.edu.tr")
    hoca = login(client, "hoca@balikesir.edu.tr")
    with monkeypatch.context() as m:
        m.setattr(mail, "send_mail", fail)
        r = apply(client, student, uploads=("ek1",), email="veli@ogr.balikesir.edu.tr")
    assert r.status_code == 200, r.text
    app_id = r.json()["id"]
    assert r.json()["status"] == "hoca_incelemesinde"
    assert client.get("/api/notifications", headers=hoca).json()  # hoca sitede yine görür

    client.post(f"/api/review/applications/{app_id}/approve", headers=hoca,
                files={"file": ("imzali.pdf", b"%PDF imzali", "application/pdf")})
    client.post("/api/review/dispatch", headers=hoca, json={"application_ids": [app_id]})
    monkeypatch.setattr(submission_policy, "today", lambda: date(2026, 8, 20))
    client.post(f"/api/applications/{app_id}/documents/defter", headers=student,
                files={"file": ("defter.pdf", b"%PDF defter", "application/pdf")})
    with monkeypatch.context() as m:
        m.setattr(mail, "send_mail", fail)
        r = client.post(f"/api/applications/{app_id}/defter/submit", headers=student)
    assert r.status_code == 200, r.text
    assert client.get(f"/api/applications/{app_id}", headers=student).json()["status"] == "defter_incelemede"


def test_test_mode_sends_everything_to_one_address(client, monkeypatch):
    s = get_settings()
    assert client.get("/api/auth/mail-mode").json() == {"mode": "outbox", "redirect_to": None}
    monkeypatch.setattr(s, "mail_redirect_to", "deneme@gmail.com")
    before = set(OUTBOX.glob("*.eml"))
    register(client, "ali@ogr.balikesir.edu.tr")
    [mail] = new_mails(before)
    assert client.get("/api/auth/mail-mode").json() == {"mode": "test", "redirect_to": "deneme@gmail.com"}
    assert str(mail["To"]) == "deneme@gmail.com"
    assert mail["Subject"].startswith("[Test → ali@ogr.balikesir.edu.tr]")
    assert "Asıl alıcı: ali@ogr.balikesir.edu.tr" in mail.get_body(("plain",)).get_content()

    monkeypatch.setattr(s, "smtp_host", "smtp.gmail.com")
    assert client.get("/api/auth/mail-mode").json() == {"mode": "test", "redirect_to": "deneme@gmail.com"}
    monkeypatch.setattr(s, "mail_redirect_to", "")
    assert client.get("/api/auth/mail-mode").json() == {"mode": "smtp", "redirect_to": None}


def test_gmail_settings(monkeypatch):
    """smtp.gmail.com:587: STARTTLS, boşluklu uygulama şifresi temizlenir. Gerçek bağlantı açılmaz."""
    from app.services import mail
    calls = []

    class FakeSMTP:
        def __init__(self, host, port, timeout):
            calls.append(("connect", host, port))

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def starttls(self):
            calls.append(("starttls",))

        def login(self, user, password):
            calls.append(("login", user, password))

        def send_message(self, msg):
            calls.append(("send", msg["From"], msg["To"]))

    s = get_settings()
    for k, v in {"smtp_host": "smtp.gmail.com", "smtp_port": 587, "smtp_user": "staj.deneme@gmail.com",
                 "smtp_password": "abcd efgh ijkl mnop", "mail_from": "staj.deneme@gmail.com"}.items():
        monkeypatch.setattr(s, k, v)
    monkeypatch.setattr(mail.smtplib, "SMTP", FakeSMTP)
    assert mail.send_mail("ali@ogr.balikesir.edu.tr", "Konu", "Metin") is None
    assert calls == [("connect", "smtp.gmail.com", 587), ("starttls",),
                     ("login", "staj.deneme@gmail.com", "abcdefghijklmnop"),
                     ("send", "staj.deneme@gmail.com", "ali@ogr.balikesir.edu.tr")]
