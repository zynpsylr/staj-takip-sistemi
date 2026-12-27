"""Staj asistanının hoca tarafı: soru kaydı, komisyona iletme, onay ve sık sorulanlar (SSS)."""

from __future__ import annotations

import io
import logging
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import ChatQuestion, ConversationTurn, FaqEntry, Notification, QuestionStatus, Role, User
from . import rag

log = logging.getLogger(__name__)
Q = QuestionStatus

FORWARDED_NOTE = ("Bu sorunun cevabı elimdeki staj belgelerinde yok, o yüzden sorunu yetkili birine, staj "
                  "komisyonuna ilettim. Cevaplanınca bildirim olarak sana gelecek.")

STUDENT_MESSAGES = {
    Q.HOCA_CEVAPLADI: "Staj asistanına sorduğun soru komisyon tarafından cevaplandı.",
    Q.DOGRULANDI: "Staj asistanının soruna verdiği cevap komisyon tarafından doğrulandı.",
    Q.DUZELTILDI: "Staj asistanının soruna verdiği cevap komisyon tarafından düzeltildi.",
    Q.KONU_DISI: "Staj asistanına sorduğun soru staj konusu dışında olduğu için kapatıldı.",
}


def short(text: str, n: int = 80) -> str:
    text = " ".join(text.split())
    return text if len(text) <= n else text[: n - 1] + "…"


def notify_commission(db: Session, q: ChatQuestion, intro: str = "Staj asistanı bir soruyu cevaplayamadı") -> None:
    for u in db.scalars(select(User).where(User.role == Role.COMMISSION)):
        db.add(Notification(user_id=u.id, link=f"/sorular?soru={q.id}", message=f"{intro}: “{short(q.question)}”"))


def notify_student(db: Session, q: ChatQuestion) -> None:
    # Öğrenci cevabı bildirimin içinde okur; bağlantı asistanda soruyu ve cevabın tamamını açar.
    reply = f" Cevap: {short(q.teacher_answer, 240)}" if q.teacher_answer else ""
    db.add(Notification(user_id=q.student_id, link=f"/asistan?soru={q.id}",
                        message=f"{STUDENT_MESSAGES[q.status]} “{short(q.question)}”{reply}"))


def record(db: Session, student: User, message: str, result: dict) -> ChatQuestion:
    """Öğrencinin sorusunu kaydeder; asistan cevaplayamadıysa komisyona iletir."""
    status = {"bilinmiyor": Q.HOCAYA_ILETILDI, "konu_disi": Q.KONU_DISI}.get(result.get("status"), Q.CEVAPLANDI)
    q = ChatQuestion(student_id=student.id, question=message, answer=result["answer"], sources=result["sources"],
                     ai=result["ai"], status=status)
    db.add(q)
    db.flush()
    db.add(ConversationTurn(student_id=student.id, question_id=q.id))
    if status == Q.HOCAYA_ILETILDI:
        notify_commission(db, q)
    return q



def forward(db: Session, q: ChatQuestion, note: str | None) -> None:
    """Öğrenci cevabı yetersiz bulup hocaya sorar."""
    if q.status not in (Q.CEVAPLANDI, Q.KONU_DISI):
        raise ValueError("Bu soru zaten komisyonda ya da cevaplandı.")
    q.status = Q.HOCAYA_ILETILDI
    q.student_note = (note or "").strip()[:1000] or None
    notify_commission(db, q, "Bir öğrenci asistanın cevabını yetersiz bulup sorusunu iletti")


def add_faq(db: Session, question: str, answer: str, user: User | None, origin: str = "hoca") -> FaqEntry:
    entry = FaqEntry(question=question.strip(), answer=answer.strip(), origin=origin,
                     created_by=user.id if user else None)
    db.add(entry)
    db.flush()
    return entry


def resolve(db: Session, q: ChatQuestion, user: User, target: QuestionStatus, answer: str | None = None,
            faq: tuple[str, str] | None = None) -> None:
    """Hocanın kararı: cevapla / doğrula / düzelt / konu dışı. Öğrenciye bildirim gider.

    faq: (soru, cevap) verilirse hocanın kişisel bilgiden arındırdığı metin SSS'ye eklenir.
    """
    allowed = {
        Q.HOCA_CEVAPLADI: {Q.HOCAYA_ILETILDI},
        Q.DOGRULANDI: {Q.CEVAPLANDI},
        Q.DUZELTILDI: {Q.CEVAPLANDI, Q.DOGRULANDI},
        Q.KONU_DISI: {Q.HOCAYA_ILETILDI, Q.CEVAPLANDI},
    }[target]
    if q.status not in allowed:
        raise ValueError("Bu soru bu işlem için uygun durumda değil.")
    if target in (Q.HOCA_CEVAPLADI, Q.DUZELTILDI):
        if not answer or not answer.strip():
            raise ValueError("Cevap boş olamaz.")
        q.teacher_answer = answer.strip()
    q.status = target
    q.answered_by = user.id
    q.answered_at = datetime.now(timezone.utc)
    if faq and target != Q.KONU_DISI:
        question, text = faq
        if question.strip() and text.strip():
            q.faq_id = add_faq(db, question, text, user).id
    notify_student(db, q)


# ---------------------------------------------------------------- SSS'nin asistana kaynak olması

def ensure_embeddings(db: Session, entries: list[FaqEntry]) -> None:
    """Vektörü olmayan (ya da başka modelle hesaplanmış) SSS kayıtlarını toplu hesaplar."""
    kb = rag.get_kb()
    if kb.vectors is None:
        return
    model = get_settings().rag_embedding_model
    todo = [e for e in entries if not e.embedding or e.embedding_model != model]
    if not todo:
        return
    try:
        vectors = kb.vectors.embeddings.embed_documents([f"{e.question}\n{e.answer}" for e in todo])
    except Exception:
        log.exception("SSS vektörleri hesaplanamadı; anahtar kelime eşleşmesi kullanılacak")
        return
    for e, v in zip(todo, vectors):
        e.embedding, e.embedding_model = list(v), model
    db.commit()


def load_faqs(db: Session) -> list[rag.Faq]:
    entries = list(db.scalars(select(FaqEntry).where(FaqEntry.active.is_(True))))
    ensure_embeddings(db, entries)
    model = get_settings().rag_embedding_model
    return [rag.Faq(e.id, e.question, e.answer, e.embedding if e.embedding_model == model else None)
            for e in entries]


# ---------------------------------------------------------------- Excel'den SSS

def parse_faq_excel(data: bytes) -> list[tuple[str, str]]:
    """İlk sayfadan soru-cevap çiftleri. Başlıkta "soru" ve "cevap"/"yanıt" geçen sütunlar kullanılır;
    başlık yoksa ilk iki sütun."""
    from openpyxl import load_workbook

    ws = load_workbook(io.BytesIO(data), read_only=True, data_only=True).worksheets[0]
    rows = [[("" if v is None else str(v)).strip() for v in r] for r in ws.iter_rows(values_only=True)]
    rows = [r for r in rows if any(r)]
    if not rows:
        return []
    header = [h.lower() for h in rows[0]]
    qi = next((i for i, h in enumerate(header) if "soru" in h), None)
    ai = next((i for i, h in enumerate(header) if "cevap" in h or "yanıt" in h or "yanit" in h), None)
    if qi is not None and ai is not None:
        body = rows[1:]
    else:
        qi, ai, body = 0, 1, rows
    pairs = []
    for r in body:
        if len(r) > max(qi, ai) and r[qi] and r[ai]:
            pairs.append((r[qi][:2000], r[ai][:5000]))
    return pairs
