"""Başvuru durum makinesi. Her geçiş kaydedilir ve öğrenciye bildirim gider."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Application, Notification, Role, Status, StatusEvent, User
from .mail import Attachment, send_mail, try_send_mail

S = Status

# (mevcut durum, yeni durum) -> geçişi yapabilecek rol
TRANSITIONS: dict[tuple[Status, Status], Role] = {
    (S.TASLAK, S.HOCA_INCELEMESINDE): Role.STUDENT,  # öğrenci imzalı EK-1'i yükleyip gönderir
    (S.HOCA_INCELEMESINDE, S.ONAYLANDI): Role.COMMISSION,
    (S.HOCA_INCELEMESINDE, S.DUZELTME_ISTENDI): Role.COMMISSION,
    (S.DUZELTME_ISTENDI, S.HOCA_INCELEMESINDE): Role.STUDENT,  # öğrenci düzeltip yeniden gönderir
    (S.ONAYLANDI, S.DUZELTME_ISTENDI): Role.COMMISSION,  # gönderilmeden önce geri alınabilir
    (S.ONAYLANDI, S.BUROYA_GONDERILDI): Role.COMMISSION,
    (S.BUROYA_GONDERILDI, S.DEFTER_INCELEMEDE): Role.STUDENT,  # staj bitince defter
    (S.ONAYLANDI, S.DEFTER_INCELEMEDE): Role.STUDENT,  # büro gönderimi öğrencinin defterini beklemez
    # İmzalı belge artık onayda eklenir; bu durum yalnızca eski kayıtlarda bulunur.
    (S.IMZALI_BELGE_YUKLENDI, S.DEFTER_BEKLENIYOR): Role.COMMISSION,
    (S.IMZALI_BELGE_YUKLENDI, S.DEFTER_INCELEMEDE): Role.STUDENT,  # staj bitince defter + sicil fişi
    (S.DEFTER_BEKLENIYOR, S.DEFTER_INCELEMEDE): Role.STUDENT,
    (S.DEFTER_INCELEMEDE, S.DEFTER_DUZELTME_ISTENDI): Role.COMMISSION,
    (S.DEFTER_DUZELTME_ISTENDI, S.DEFTER_INCELEMEDE): Role.STUDENT,
    (S.DEFTER_INCELEMEDE, S.STAJ_ONAYLANDI): Role.COMMISSION,
    (S.STAJ_ONAYLANDI, S.AKTARILDI): Role.COMMISSION,
}

LABELS = {
    S.TASLAK: "Taslak (imza bekleniyor)",
    S.HOCA_INCELEMESINDE: "Hoca incelemesinde",
    S.DUZELTME_ISTENDI: "Düzeltme istendi",
    S.ONAYLANDI: "Onaylandı",
    S.BUROYA_GONDERILDI: "Staj bürosuna gönderildi",
    S.IMZALI_BELGE_YUKLENDI: "İmzalı belge yüklendi",
    S.DEFTER_BEKLENIYOR: "Defter bekleniyor",
    S.DEFTER_INCELEMEDE: "Defter incelemede",
    S.DEFTER_DUZELTME_ISTENDI: "Defter düzeltme istendi",
    S.STAJ_ONAYLANDI: "Staj onaylandı",
    S.AKTARILDI: "Danışmanlara aktarıldı",
    S.IPTAL: "İptal edildi",
}

MESSAGES = {
    S.HOCA_INCELEMESINDE: "Staj başvurunuz alındı ve komisyon incelemesine düştü.",
    S.DUZELTME_ISTENDI: "Staj evraklarınızda eksiklik tespit edildi. Lütfen düzeltip tekrar yükleyiniz.",
    S.ONAYLANDI: (
        "Staj başvurunuz onaylandı. Komisyonun imzaladığı belge bu e-postanın ekinde ve başvuru sayfanızdadır. "
        "Staj başlangıcından 3 gün önce e-Devlet'ten 4A işe giriş bildirgenizi kontrol ediniz; "
        "SGK girişi yoksa staja başlamayınız. Islak imzalı kabul formunun aslını bölüm sekreterliğine teslim ediniz."
    ),
    S.BUROYA_GONDERILDI: "Bilgileriniz sigorta girişi için staj bürosuna gönderilmiştir.",
    S.IMZALI_BELGE_YUKLENDI: (
        "Komisyonun imzaladığı belge sisteme yüklendi. Staj başlangıcından 3 gün önce "
        "e-Devlet'ten 4A işe giriş bildirgenizi kontrol ediniz; SGK girişi yoksa staja başlamayınız."
    ),
    S.DEFTER_INCELEMEDE: "Staj defteriniz alındı, komisyon incelemesine düştü.",
    S.DEFTER_DUZELTME_ISTENDI: "Staj defterinizde eksiklik tespit edildi. Lütfen düzeltip tekrar yükleyiniz.",
    S.STAJ_ONAYLANDI: "Stajınız komisyon tarafından onaylanmıştır.",
}


def bureau_state(app: Application) -> str | None:
    """Komisyon için büro gönderimi: "bekliyor", "gonderildi" ya da (onaylanmamışsa) None.

    Hoca onaylamış ama büroya hiç gönderilmemiş başvuru, sonraki aşamalara geçmiş olsa da bekler.
    """
    if app.status in (S.TASLAK, S.HOCA_INCELEMESINDE, S.DUZELTME_ISTENDI, S.IPTAL):
        return None
    # Değişiklik için geri dönen başvuru yeniden onaylanınca büroya da yeniden gönderilir
    last = max((i for i, e in enumerate(app.events) if e.to_status == S.DUZELTME_ISTENDI), default=-1)
    steps = {e.to_status for e in app.events[last + 1:]}
    if app.dispatch_id is not None or S.BUROYA_GONDERILDI in steps:
        return "gonderildi"
    return "bekliyor" if S.ONAYLANDI in steps else None


def awaiting_dispatch(app: Application) -> bool:
    return bureau_state(app) == "bekliyor"


class TransitionError(Exception):
    pass


def can_transition(current: Status, target: Status, role: Role) -> bool:
    return TRANSITIONS.get((current, target)) == role


def transition(db: Session, app: Application, target: Status, actor: User, note: str | None = None, *, email: bool = True,
               attachments: list[Attachment] | None = None) -> None:
    if not can_transition(app.status, target, actor.role):
        raise TransitionError(f"{LABELS[app.status]} durumundan {LABELS[target]} durumuna geçilemez.")
    record(db, app, target, actor, note, email=email, attachments=attachments)


def record(db: Session, app: Application, target: Status, actor: User, note: str | None = None, *, email: bool = True,
           attachments: list[Attachment] | None = None, message: str | None = None) -> None:
    """Geçişi doğrulamadan kaydeder (ilk başvuru ve kabul edilen talepler için). message: hazır metnin yerine."""
    db.add(StatusEvent(application=app, from_status=app.status if app.id else None,
                       to_status=target, actor_id=actor.id, note=note))
    app.status = target
    if target in (S.DUZELTME_ISTENDI, S.DEFTER_DUZELTME_ISTENDI):
        app.commission_note = note
    # Danışmanlara aktarım hocanın işi: öğrenci için süreç staj onayıyla tamamlanır, bildirim gitmez
    if target in (S.TASLAK, S.AKTARILDI):
        return
    custom = message is not None
    message = message or MESSAGES.get(target, f"Başvurunuzun durumu: {LABELS[target]}")
    if not custom and note and target in (S.ONAYLANDI, S.DUZELTME_ISTENDI, S.DEFTER_DUZELTME_ISTENDI, S.STAJ_ONAYLANDI):
        message += f"\nKomisyon notu: {note}"
    in_app = message.replace("bu e-postanın ekinde ve başvuru sayfanızdadır", "başvuru sayfanızdadır")
    db.add(Notification(user_id=app.student_id, application_id=app.id, message=in_app))
    if email:
        subject = f"Staj başvurusu: {LABELS[target]}"
        if actor.role == Role.COMMISSION:
            # Hocanın kararı öğrenciye ulaşmalı: gönderilemezse işlem geri alınır, hoca tekrar dener
            send_mail(app.email, subject, message, attachments)
        else:
            # Öğrencinin gönderdiği başvuru/defter e-posta sorunu yüzünden kaybolmaz; bildirim sitede durur
            try_send_mail(app.email, subject, message, attachments)
    if target in TO_COMMISSION:
        message = TO_COMMISSION[target].format(name=app_title(app), no=app.student_no)
        if note and note.startswith("Öğrenci notu: "):
            message += "\n" + note
        notify_commission(db, app, message)


def app_title(app: Application) -> str:
    """Kayıtların adı: "Öğrenci adı - Şirket adı"."""
    return " - ".join(p for p in (app.full_name, app.company_name) if p) or "Staj başvurusu"


# Öğrenci bir şey gönderdiğinde hocaya giden bildirim
TO_COMMISSION = {
    S.HOCA_INCELEMESINDE: "{name} ({no}) staj başvurusunu gönderdi, incelemeni bekliyor.",
    S.DEFTER_INCELEMEDE: "{name} ({no}) staj defterini yükledi, incelemeni bekliyor.",
}


def notify_commission(db: Session, app: Application, message: str) -> None:
    for u in db.scalars(select(User).where(User.role == Role.COMMISSION)):
        db.add(Notification(user_id=u.id, application_id=app.id, message=message))
        try_send_mail(u.email, f"Staj sistemi: {app_title(app)}", message)
