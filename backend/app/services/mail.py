"""E-posta gönderimi. SMTP ayarı yoksa e-postalar outbox klasörüne .eml dosyası olarak yazılır."""

import smtplib
import uuid
from email.message import EmailMessage
from pathlib import Path

from ..config import get_settings


def send_mail(to: str, subject: str, body: str, attachments: list[Path] | None = None) -> Path | None:
    s = get_settings()
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = s.mail_from, to, subject
    msg.set_content(body)
    for path in attachments or []:
        msg.add_attachment(path.read_bytes(), maintype="application",
                           subtype="vnd.openxmlformats-officedocument.spreadsheetml.sheet", filename=path.name)
    if s.smtp_host:
        with smtplib.SMTP(s.smtp_host, s.smtp_port) as smtp:
            smtp.starttls()
            if s.smtp_user:
                smtp.login(s.smtp_user, s.smtp_password)
            smtp.send_message(msg)
        return None
    s.outbox_dir.mkdir(parents=True, exist_ok=True)
    out = s.outbox_dir / f"{uuid.uuid4().hex}.eml"
    out.write_bytes(bytes(msg))
    return out
