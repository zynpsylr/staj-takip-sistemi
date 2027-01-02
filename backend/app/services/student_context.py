"""Staj asistanı için öğrencinin kendi staj kayıtlarının kısa özeti.

Modele yalnızca soruyu cevaplamak için gereken alanlar gider: staj türü, durum, tarihler, gün sayısı,
işyeri adı, ücretli olup olmadığı, eksik belgeler, ön kontrol uyarıları ve komisyon notu. T.C. kimlik no,
telefon, e-posta, doğum tarihi, adresler, vergi/banka/IBAN ve yetkili iletişim bilgileri GÖNDERİLMEZ.
"""

from __future__ import annotations

import re
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import Application, DocKind, InternshipKind, Status, User
from . import student_requests
from .review import load_periods
from .submission_policy import MIN_LEAD_DAYS, NORMAL_LEAD_DAYS, handover_deadline

S = Status

# Onaylanmış ve süreci devam eden stajlar (toplama "planlanan" olarak girer)
IN_PROGRESS = {S.ONAYLANDI, S.BUROYA_GONDERILDI, S.IMZALI_BELGE_YUKLENDI, S.DEFTER_BEKLENIYOR,
               S.DEFTER_INCELEMEDE, S.DEFTER_DUZELTME_ISTENDI}
DONE = {S.STAJ_ONAYLANDI, S.AKTARILDI}

# Öğrencinin sitede gördüğü beş aşama (frontend/src/components/common.tsx STUDENT_PHASES ile aynı).
# Büroya gönderim ve danışmana aktarım komisyonun iç işleridir; öğrenciye "Staj" ve "Tamamlandı" görünür.
PHASES = [
    ("Başvuru formları", {S.TASLAK, S.DUZELTME_ISTENDI}),
    ("Hoca onayı", {S.HOCA_INCELEMESINDE}),
    ("Staj", {S.ONAYLANDI, S.BUROYA_GONDERILDI, S.IMZALI_BELGE_YUKLENDI, S.DEFTER_BEKLENIYOR}),
    ("Hoca incelemesi", {S.DEFTER_INCELEMEDE, S.DEFTER_DUZELTME_ISTENDI}),
    ("Tamamlandı", {S.STAJ_ONAYLANDI, S.AKTARILDI}),
]


def phase(status: Status) -> tuple[int, str]:
    return next((i, title) for i, (title, statuses) in enumerate(PHASES, 1) if status in statuses)


def status_label(status: Status) -> str:
    """Sitedeki rozet: taslak ve düzeltme durumları kendi adıyla, diğerleri aşama adıyla."""
    if status == S.TASLAK:
        return "Taslak"
    if status == S.DUZELTME_ISTENDI:
        return "Düzeltme istendi"
    if status == S.DEFTER_DUZELTME_ISTENDI:
        return "Defter düzeltme istendi"
    if status == S.IPTAL:
        return "İptal edildi"
    return phase(status)[1]


SEKRETERLIK = "Islak imzalı kabul formunun aslını bölüm sekreterliğine ver."
SGK = "Staja başlamadan önce e-Devlet'ten SGK girişini kontrol et; giriş yoksa staja başlama."
DEFTER = ("Staj bitince staj defterini yükleyip hocaya gönder; sicil fişini firma doldurup kapalı zarfla verir, "
          "zarfı elden teslim et.")
# Sitedeki "sıradaki adım" ipuçlarıyla aynı anlam, biraz daha ayrıntılı.
NEXT_STEP = {
    S.TASLAK: "Formları doldur, EK-1'i işyerine imzalatıp kaşelet, yükle ve başvuruyu gönder.",
    S.DUZELTME_ISTENDI: "Hoca düzeltme istedi: notu oku, düzeltip yeniden gönder.",
    S.HOCA_INCELEMESINDE: "Başvurun hocanın incelemesinde; bir şey yapman gerekmiyor. Sonuç e-postayla da gelir.",
    S.ONAYLANDI: f"{SEKRETERLIK} {SGK} {DEFTER}",
    S.BUROYA_GONDERILDI: f"{SEKRETERLIK} {SGK} {DEFTER}",
    S.IMZALI_BELGE_YUKLENDI: f"{SGK} {DEFTER}",
    S.DEFTER_BEKLENIYOR: "Staj defterini yükleyip hocaya gönder; sicil fişini kapalı zarfla elden teslim et.",
    S.DEFTER_INCELEMEDE: "Defterin hocanın incelemesinde; bir şey yapman gerekmiyor.",
    S.DEFTER_DUZELTME_ISTENDI: "Hoca defterde düzeltme istedi: notu oku, defteri yeniden yükle.",
    S.STAJ_ONAYLANDI: "Staj süreci tamamlandı.",
    S.AKTARILDI: "Staj süreci tamamlandı.",
    S.IPTAL: "Bu staj iptal edildi; toplam güne sayılmaz. Yeni staj için yeni başvuru yap.",
}

DOC_NAMES = {DocKind.EK1: "imzalı EK-1/EK-1A", DocKind.EK2: "imzalı EK-2", DocKind.DEFTER: "staj defteri",
             DocKind.SICIL: "sicil fişi", DocKind.IMZALI_KABUL: "komisyon imzalı kabul belgesi",
             DocKind.TRANSKRIPT: "transkript"}


def _d(v: date | None) -> str:
    return v.strftime("%d.%m.%Y") if v else "girilmemiş"


def _missing_docs(app: Application) -> list[str]:
    have = {d.kind for d in app.documents if d.active}
    need = []
    if app.status in (S.TASLAK, S.DUZELTME_ISTENDI):
        need.append(DocKind.EK1)
        if app.paid:
            need.append(DocKind.EK2)
        if app.kind == InternshipKind.DONEM_ICI:
            need.append(DocKind.TRANSKRIPT)
    if app.status in (S.DEFTER_BEKLENIYOR, S.DEFTER_DUZELTME_ISTENDI, S.IMZALI_BELGE_YUKLENDI,
                      S.ONAYLANDI, S.BUROYA_GONDERILDI):
        need.append(DocKind.DEFTER)
    return [DOC_NAMES[k] for k in need if k not in have]


DEFTER_WAITING = {S.ONAYLANDI, S.BUROYA_GONDERILDI, S.IMZALI_BELGE_YUKLENDI, S.DEFTER_BEKLENIYOR,
                  S.DEFTER_DUZELTME_ISTENDI}


def timing(app: Application, today: date) -> str:
    if not app.start_date or not app.end_date:
        return ""
    if today < app.start_date:
        return f" (başlamasına {(app.start_date - today).days} gün var)"
    if today <= app.end_date:
        return " (devam ediyor)"
    return f" (bitti, {(today - app.end_date).days} gün önce)"


def describe(app: Application, n: int, today: date | None = None, periods=()) -> str:
    kind = "yaz stajı (EK-1)" if app.kind == InternshipKind.YAZ else "dönem içi staj (EK-1A)"
    lines = [
        f"Staj kaydı {n}: {app.internship_no}. staj, {kind}",
        f"- Durum: {status_label(app.status)}"
        + ("" if app.status == S.IPTAL else f" (aşama {phase(app.status)[0]}/5: {phase(app.status)[1]})"),
        f"- İşyeri: {app.company_name or 'girilmemiş'}",
        f"- Tarihler: {_d(app.start_date)} - {_d(app.end_date)}, {app.work_days:g} iş günü"
        + (", cumartesi dahil" if app.saturday_included else "") + timing(app, today or date.today()),
        f"- Ücretli: {'evet' if app.paid else 'hayır'}",
    ]
    if app.status in (S.TASLAK, S.DUZELTME_ISTENDI) and app.start_date:
        lines.append(f"- Gönderim süresi: en geç {app.start_date - timedelta(days=NORMAL_LEAD_DAYS):%d.%m.%Y} önerilir; "
                     f"{app.start_date - timedelta(days=MIN_LEAD_DAYS):%d.%m.%Y} sonrasında başvuru gönderilemez")
    if app.status in DEFTER_WAITING and app.end_date:
        due = handover_deadline(app.end_date, periods)
        late = " (bu tarih geçti)" if due and (today or date.today()) > due else ""
        lines.append("- Defter ve sicil fişi son teslim (stajı izleyen yarıyılın ilk 30 günü): "
                     + (f"{due:%d.%m.%Y}{late}" if due else "izleyen yarıyılın başlangıcı takvimde henüz yok"))
    if app.submitted_at:
        lines.append(f"- Gönderilme: {app.submitted_at:%d.%m.%Y}")
    request = student_requests.pending(app)
    if request:
        lines.append(f"- {student_requests.NAMES[request.kind]}: komisyonun kararını bekliyor")
    missing = _missing_docs(app)
    if missing:
        lines.append("- Eksik belgeler: " + ", ".join(missing))
    warnings = [c for c in (app.checks or []) if c.get("result") == "uyari" and c.get("no") != 13]
    if warnings and app.status in (S.TASLAK, S.DUZELTME_ISTENDI, S.HOCA_INCELEMESINDE):
        lines.append("- Ön kontrol uyarıları (karar komisyonundur): " + "; ".join(
            c["title"] + (f" ({c['message']})" if c.get("message") else "") for c in warnings))
    if app.commission_note and app.status in (S.DUZELTME_ISTENDI, S.DEFTER_DUZELTME_ISTENDI):
        lines.append(f"- Komisyon notu: {app.commission_note}")
    lines.append(f"- Sıradaki adım: {NEXT_STEP[app.status]}")
    return "\n".join(lines)


def status_line(app: Application) -> str:
    """Başvuru durumu sorusu için tek satır; model genel laf etmesin diye kodda kurulur."""
    where = app.company_name or "işyeri girilmemiş"
    when = f", {_d(app.start_date)} - {_d(app.end_date)}" if app.start_date else ""
    if app.status in DONE:
        return f"- {app.internship_no}. staj ({where}{when}): tamamlandı."
    return f"- {app.internship_no}. staj ({where}{when}): {status_label(app.status)}. Sıradaki adım: {NEXT_STEP[app.status]}"


def days_sentence(total: int, done: float, planned: float) -> str:
    """Gün sorularının cevabı kodda kurulur; model devam eden stajı tamamlanmış saymasın."""
    if done >= total:
        text = f"Toplam {total} iş günü staj gerekiyor ve hepsini tamamladın, eksik günün yok."
        if planned:
            text += f" Ayrıca devam eden {planned:g} günlük bir stajın da var."
        return text
    text = (f"Toplam {total} iş günü staj gerekiyor; {done:g} gününü tamamladın, {total - done:g} gün eksiğin var." if done
            else f"Henüz tamamlanmış stajın yok; toplam {total} iş günü staj yapman gerekiyor.")
    if planned:
        rest = total - done - planned
        text += (f" Devam eden {planned:g} günlük stajın kabul edilince "
                 + ("eksiğin kalmayacak." if rest <= 0 else f"{rest:g} gün eksiğin kalacak."))
    return text


def student_summary(db: Session, user: User) -> str:
    apps = db.scalars(select(Application).where(Application.student_id == user.id)
                      .order_by(Application.internship_no, Application.id)).all()
    total = get_settings().total_required_days
    if not apps:
        return (f"Sistemde kayıtlı staj başvurun yok. Bölümde toplam {total} iş günü staj zorunludur.\n"
                "HAZIR DURUM LİSTESİ (başvuru durumu sorularında aynen yaz): Henüz başvurun yok. Sıradaki adım: "
                "menüdeki \"Yeni başvuru\" ile formları doldur, EK-1'i işyerine imzalatıp kaşelet, yükle ve gönder.")
    done = sum(a.work_days for a in apps if a.status in DONE)
    planned = sum(a.work_days for a in apps if a.status in IN_PROGRESS)
    periods = load_periods(db)
    parts = [describe(a, i, periods=periods) for i, a in enumerate(apps, 1)]
    left_now = max(total - done, 0)
    summary = (f"Gün özeti: zorunlu toplam {total} iş günü. Komisyonca kabul edilip TAMAMLANAN: {done:g} gün. "
               f"Şu an eksik: {left_now:g} gün.")
    if planned:
        summary += (f" Onaylı ama henüz tamamlanmamış (devam eden ya da incelemede): {planned:g} gün; bunlar da "
                    f"kabul edilirse eksik {max(total - done - planned, 0):g} gün kalır.")
    summary += f"\nHAZIR CÜMLE (gün sorularında aynen kullan): {days_sentence(total, done, planned)}"
    summary += ("\nHAZIR DURUM LİSTESİ (\"başvurum ne durumda\", \"sıradaki adımım ne\" gibi sorularda bu maddeleri "
                "aynen yaz, her başvuruyu işyeri adıyla an, genel tavsiye ekleme):\n"
                + "\n".join(status_line(a) for a in apps))
    parts.append(summary)
    return "\n\n".join(parts)


DAY_WORDS = re.compile(r"gün|gun|eksi|tamamla|kaç staj|kac staj|yeterli")
STATUS_WORDS = re.compile(r"durum|başvur|basvur|sıradaki|siradaki|adım|adim|ne yapma|aşama|asama|nerede kald|ne oldu")


def focus_summary(summary: str, message: str) -> str:
    """Hazır cümleler yalnızca ilgili soruda kalır; yoksa model her cevaba gün ya da durum özeti ekliyordu."""
    low = message.replace("İ", "i").replace("I", "ı").lower()
    if not DAY_WORDS.search(low):
        summary = re.sub(r"\nHAZIR CÜMLE[^\n]*", "", summary)
    if not STATUS_WORDS.search(low):
        summary = re.sub(r"\nHAZIR DURUM LİSTESİ.*\Z", "", summary, flags=re.S)
    return summary
