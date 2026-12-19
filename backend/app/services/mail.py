"""E-posta gönderimi. SMTP ayarı yoksa e-postalar outbox klasörüne .eml dosyası olarak yazılır."""

import smtplib
import uuid
from email import policy
from email.message import EmailMessage
from email.parser import BytesParser
from pathlib import Path

from ..config import get_settings


Attachment = Path | tuple[str, bytes, str]  # dosya yolu ya da (ad, içerik, mime türü)


def send_mail(to: str, subject: str, body: str, attachments: list[Attachment] | None = None,
              reply_to: str | None = None) -> Path | None:
    s = get_settings()
    msg = EmailMessage()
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
        with smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=20) as smtp:
            smtp.starttls()
            if s.smtp_user:
                smtp.login(s.smtp_user, s.smtp_password)
            smtp.send_message(msg)
        return None
    s.outbox_dir.mkdir(parents=True, exist_ok=True)
    out = s.outbox_dir / f"{uuid.uuid4().hex}.eml"
    out.write_bytes(bytes(msg))
    return out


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
