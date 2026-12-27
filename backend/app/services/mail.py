"""E-posta gönderimi. SMTP ayarı yoksa e-postalar outbox klasörüne .eml dosyası olarak yazılır."""

import logging
import re
import smtplib
import threading
import uuid
from collections import Counter
from datetime import date
from email import policy
from email.message import EmailMessage
from email.parser import BytesParser
from pathlib import Path

import httpx

from ..config import get_settings


log = logging.getLogger(__name__)

Attachment = Path | tuple[str, bytes, str]  # dosya yolu ya da (ad, içerik, mime türü)


def mail_mode() -> str:
    """"smtp": gerçek gönderim, "test": hepsi MAIL_REDIRECT_TO adresine, "outbox": yalnızca yerel klasör,
    "demo": herkese açık demo, süreç e-postaları gönderilmez."""
    s = get_settings()
    if s.public_demo:
        return "demo"
    if s.mail_redirect_to:
        return "test"
    return "smtp" if s.smtp_host else "outbox"


def send_mail(to: str, subject: str, body: str, attachments: list[Attachment] | None = None,
              reply_to: str | None = None) -> Path | None:
    s = get_settings()
    if s.public_demo:
        # Demo hoca girişi herkese açık: SMTP ayarlanmış olsa bile büroya ya da başka adrese e-posta gitmez
        log.info("Demo: e-posta gönderilmedi")
        return None
    msg = EmailMessage()
    if s.mail_redirect_to:
        # Test modu: kimseye gerçek e-posta gitmez; asıl alıcı konu ve metinde görünür
        subject = f"[Test → {to}] {subject}"
        body = f"Bu e-posta test modunda gönderildi. Asıl alıcı: {to}\n\n{body}"
        to = s.mail_redirect_to
    msg["From"], msg["To"], msg["Subject"] = s.mail_from, to, subject
    if reply_to:
        msg["Reply-To"] = reply_to
    msg.set_content(body)
    for att in attachments or []:
        if isinstance(att, Path):
            att = (att.name, att.read_bytes(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
        name, data, mime = att
        maintype, subtype = mime.split("/", 1)
        msg.add_attachment(data, maintype=maintype, subtype=subtype, filename=name)
    if s.smtp_host:
        password = s.smtp_password
        if s.smtp_host.endswith("gmail.com"):
            password = password.replace(" ", "")  # Gmail uygulama şifresi "abcd efgh ijkl mnop" diye kopyalanır
        # 465: baştan şifreli bağlantı; 587 (Gmail, Outlook, okul sunucusu): STARTTLS
        smtp_class = smtplib.SMTP_SSL if s.smtp_port == 465 else smtplib.SMTP
        with smtp_class(s.smtp_host, s.smtp_port, timeout=20) as smtp:
            if s.smtp_port != 465:
                smtp.starttls()
            if s.smtp_user:
                smtp.login(s.smtp_user, password)
            smtp.send_message(msg)
        return None
    s.outbox_dir.mkdir(parents=True, exist_ok=True)
    out = s.outbox_dir / f"{uuid.uuid4().hex}.eml"
    out.write_bytes(bytes(msg))
    return out


PER_ADDRESS_DAILY = 3
_relay_lock = threading.Lock()
_relay_day: date | None = None
_relay_sent: Counter = Counter()


def account_mail_enabled() -> bool:
    s = get_settings()
    return not s.public_demo or bool(s.mail_relay_url)


def demo_can_mail(to: str) -> bool:
    """Demoda yalnızca öğrenci numaralı okul adresine gönderilir: büro, hoca ve örnek kayıtlar dışarıda kalır."""
    local, _, domain = to.lower().partition("@")
    return domain == get_settings().student_email_domain and re.fullmatch(r"\d{9,12}", local) is not None


def _take_relay_slot(to: str) -> None:
    """Günlük toplam ve adres başına sınır. Sayaç bellektedir; asıl günlük sınırı Apps Script de uygular."""
    global _relay_day
    with _relay_lock:
        if _relay_day != date.today():
            _relay_day = date.today()
            _relay_sent.clear()
        if _relay_sent[to] >= PER_ADDRESS_DAILY or _relay_sent.total() >= get_settings().mail_relay_daily_limit:
            raise OSError("Demo e-posta sınırı doldu")
        _relay_sent[to] += 1


def _return_relay_slot(to: str) -> None:
    with _relay_lock:
        if _relay_sent[to] > 0:
            _relay_sent[to] -= 1


def _relay_reason(data) -> str:
    """Apps Script'in bildirdiği neden; içinde adres ya da bağlantı varsa gizlenir."""
    if not isinstance(data, dict) or not data.get("neden"):
        return "neden bildirilmedi"
    text = " ".join(f"{data['neden']} {data.get('ayrinti') or ''}".split())
    return re.sub(r"\S+@\S+|\w+://\S+", "***", text)[:200]


def send_account_mail(to: str, subject: str, body: str) -> None:
    """Doğrulama ve şifre yenileme e-postası. Gönderilemezse OSError ya da SMTPException verir."""
    s = get_settings()
    if not s.public_demo:
        send_mail(to, subject, body)
        return
    if not s.mail_relay_url or not demo_can_mail(to):
        raise OSError("Demoda bu adrese e-posta gönderilmez")
    _take_relay_slot(to.lower())
    try:
        # Apps Script cevabı yönlendirmeyle verir
        resp = httpx.post(s.mail_relay_url, json={"to": to, "subject": subject, "body": body},
                          timeout=20, follow_redirects=True)
        data = resp.json() if resp.status_code == 200 else None
    except (httpx.HTTPError, httpx.InvalidURL, ValueError) as e:
        if not isinstance(e, httpx.ReadTimeout):  # cevap gelmediyse e-posta gitmiş olabilir, hak sayılır
            _return_relay_slot(to.lower())
        # Hata metni gizli adresi içerebilir; günlüğe yalnızca türü yazılır
        raise OSError(f"E-posta aktarıcısına ulaşılamadı: {type(e).__name__}") from None
    if not isinstance(data, dict) or data.get("ok") is not True:
        _return_relay_slot(to.lower())
        raise OSError(f"E-posta aktarıcısı göndermedi (HTTP {resp.status_code}): {_relay_reason(data)}")


def find_outbox_mail(attachment: str) -> tuple[str, str] | None:
    """Outbox'taki e-postayı ek dosyasının adıyla bulur: (konu, metin)."""
    for path in get_settings().outbox_dir.glob("*.eml"):
        try:
            msg = BytesParser(policy=policy.default).parsebytes(path.read_bytes())
        except OSError:
            continue
        if any(a.get_filename() == attachment for a in msg.iter_attachments()):
            text = msg.get_body(("plain",))
            return str(msg["Subject"]), text.get_content() if text else ""
    return None


def try_send_mail(to: str, subject: str, body: str, attachments: list[Attachment] | None = None) -> bool:
    """Gönderilemezse hata vermez (kayıt yine kaydedilir); sorun sunucu günlüğüne yazılır."""
    try:
        send_mail(to, subject, body, attachments)
    except (smtplib.SMTPException, OSError):
        log.warning("E-posta gönderilemedi: %s", subject, exc_info=True)
        return False
    return True
