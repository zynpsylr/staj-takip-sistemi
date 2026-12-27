"""Staj asistanı (RAG chatbot) uçları: öğrencinin soruları ve komisyonun incelemesi."""
import logging
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import CalendarEntry, ChatQuestion, FaqEntry, QuestionStatus, Role, User
from ..schemas import UtcDatetime
from ..security import commission_only, current_user, student_only
from ..services import questions, rag
from ..services.student_context import student_summary
from ..models import ConversationTurn  # noqa: E402,I001  (ayrı satır: PR 13 üstteki içe aktarımı değiştiriyor)

router = APIRouter(prefix="/api", tags=["asistan"])
log = logging.getLogger(__name__)
Q = QuestionStatus


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=4000)


class ChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=1000)
    history: list[ChatTurn] = Field(default_factory=list, max_length=20)


class SourceOut(BaseModel):
    n: int
    title: str
    file: str
    page: int | None
    excerpt: str
    cited: bool


class ChatOut(BaseModel):
    answer: str
    sources: list[SourceOut]
    ai: bool
    question_id: int | None = None
    question_status: QuestionStatus | None = None


class KaynakOut(BaseModel):
    file: str
    title: str
    chunks: int


class QuestionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    question: str
    answer: str
    sources: list[SourceOut] | None
    ai: bool
    status: QuestionStatus
    student_note: str | None
    teacher_answer: str | None
    answered_at: UtcDatetime | None
    faq_id: int | None
    created_at: UtcDatetime


class ReviewQuestionOut(QuestionOut):
    student_name: str = ""


class ForwardIn(BaseModel):
    note: str | None = Field(default=None, max_length=1000)


class ResolveIn(BaseModel):
    action: Literal["cevapla", "dogrula", "duzelt", "konu_disi"]
    answer: str | None = Field(default=None, max_length=5000)
    # Paylaşım: hocanın kişisel bilgiden arındırdığı soru-cevap SSS'ye eklenir; boşsa eklenmez.
    faq_question: str | None = Field(default=None, max_length=2000)
    faq_answer: str | None = Field(default=None, max_length=5000)


class FaqIn(BaseModel):
    question: str = Field(min_length=3, max_length=2000)
    answer: str = Field(min_length=1, max_length=5000)


class FaqOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    question: str
    answer: str
    origin: str
    created_at: UtcDatetime


# ---------------------------------------------------------------- sohbet

@router.post("/chat", response_model=ChatOut)
def chat(body: ChatIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    message = body.message.strip()
    if not message:
        raise HTTPException(422, "Soru boş olamaz")
    student = user.role == Role.STUDENT
    try:
        # Öğrenci kendi stajlarını sorabilsin diye kayıt özeti eklenir (kişisel kimlik/banka bilgisi içermez).
        summary = student_summary(db, user) if student else None
        calendar = [rag.CalendarItem(e.kind.value, e.start, e.end, e.label) for e in db.scalars(select(CalendarEntry))]
        result = rag.answer(message, [t.model_dump() for t in body.history], summary, questions.load_faqs(db), calendar)
    except Exception:
        log.exception("Staj asistanı cevap üretemedi")
        raise HTTPException(503, "Asistan şu an cevap veremiyor. Biraz sonra tekrar dene.")
    if not student:  # hocanın denemeleri kayda geçmez
        return result
    q = questions.record(db, user, message, result)
    if q.status == Q.HOCAYA_ILETILDI:
        # Modelin "kaynaklarda yok" cümlesi iç not gibi okunuyordu; öğrenci yalnızca sabit metni görür.
        q.answer = questions.FORWARDED_NOTE
    db.commit()
    return {**result, "answer": q.answer, "question_id": q.id, "question_status": q.status}


@router.get("/chat/questions", response_model=list[QuestionOut])
def my_questions(user: User = Depends(student_only), db: Session = Depends(get_db)):
    return db.scalars(select(ChatQuestion).where(ChatQuestion.student_id == user.id)
                      .order_by(ChatQuestion.id.desc()).limit(100)).all()


HISTORY_PAGE = 30


@router.get("/chat/history", response_model=list[QuestionOut])
def history(before: int | None = None, limit: int = Query(HISTORY_PAGE, ge=1, le=100),
            user: User = Depends(student_only), db: Session = Depends(get_db)):
    """Öğrencinin konuşması, eskiden yeniye; en son `limit` soru. Daha eskisi için before=<en eski soru id>.
    Hocanın cevabı sorunun kaydında gelir."""
    stmt = (select(ChatQuestion).join(ConversationTurn, ConversationTurn.question_id == ChatQuestion.id)
            .where(ConversationTurn.student_id == user.id))
    if before is not None:
        stmt = stmt.where(ChatQuestion.id < before)
    rows = db.scalars(stmt.order_by(ChatQuestion.id.desc()).limit(limit)).all()
    return list(reversed(rows))


@router.delete("/chat/history", status_code=204)
def clear_history(user: User = Depends(student_only), db: Session = Depends(get_db)):
    """Geçmişi sil: öğrencinin konuşması silinir; soru komisyonun inceleme kaydında kalır."""
    db.execute(delete(ConversationTurn).where(ConversationTurn.student_id == user.id))
    db.commit()


@router.post("/chat/questions/{qid}/forward", response_model=QuestionOut)
def forward(qid: int, body: ForwardIn, user: User = Depends(student_only), db: Session = Depends(get_db)):
    q = db.get(ChatQuestion, qid)
    if q is None or q.student_id != user.id:
        raise HTTPException(404, "Soru bulunamadı")
    try:
        questions.forward(db, q, body.note)
    except ValueError as e:
        raise HTTPException(409, str(e))
    db.commit()
    return q


# ---------------------------------------------------------------- komisyon

@router.get("/review/questions", response_model=list[ReviewQuestionOut])
def review_questions(status: list[QuestionStatus] = Query(default=[]), _: User = Depends(commission_only),
                     db: Session = Depends(get_db)):
    """status birden çok verilebilir: ?status=hoca_cevapladi&status=dogrulandi"""
    stmt = select(ChatQuestion, User.full_name).join(User, User.id == ChatQuestion.student_id)
    if status:
        stmt = stmt.where(ChatQuestion.status.in_(status))
    rows = db.execute(stmt.order_by(ChatQuestion.id.desc()).limit(500)).all()
    return [ReviewQuestionOut.model_validate(q).model_copy(update={"student_name": name}) for q, name in rows]


@router.get("/review/questions/counts")
def review_counts(_: User = Depends(commission_only), db: Session = Depends(get_db)):
    counts = {s.value: 0 for s in QuestionStatus}
    for (status,) in db.execute(select(ChatQuestion.status)):
        counts[status.value] += 1
    return counts


@router.post("/review/questions/{qid}", response_model=ReviewQuestionOut)
def resolve(qid: int, body: ResolveIn, user: User = Depends(commission_only), db: Session = Depends(get_db)):
    q = db.get(ChatQuestion, qid)
    if q is None:
        raise HTTPException(404, "Soru bulunamadı")
    target = {"cevapla": Q.HOCA_CEVAPLADI, "dogrula": Q.DOGRULANDI, "duzelt": Q.DUZELTILDI,
              "konu_disi": Q.KONU_DISI}[body.action]
    faq = (body.faq_question or "", body.faq_answer or "") if body.faq_question and body.faq_answer else None
    try:
        questions.resolve(db, q, user, target, body.answer, faq)
    except ValueError as e:
        raise HTTPException(409, str(e))
    db.commit()
    student = db.get(User, q.student_id)
    return ReviewQuestionOut.model_validate(q).model_copy(update={"student_name": student.full_name})


@router.get("/review/faq", response_model=list[FaqOut])
def faq_list(_: User = Depends(commission_only), db: Session = Depends(get_db)):
    return db.scalars(select(FaqEntry).where(FaqEntry.active.is_(True)).order_by(FaqEntry.id.desc())).all()


@router.post("/review/faq", response_model=FaqOut, status_code=201)
def faq_add(body: FaqIn, user: User = Depends(commission_only), db: Session = Depends(get_db)):
    entry = questions.add_faq(db, body.question, body.answer, user)
    db.commit()
    return entry


@router.put("/review/faq/{fid}", response_model=FaqOut)
def faq_edit(fid: int, body: FaqIn, _: User = Depends(commission_only), db: Session = Depends(get_db)):
    entry = db.get(FaqEntry, fid)
    if entry is None or not entry.active:
        raise HTTPException(404, "Kayıt bulunamadı")
    entry.question, entry.answer, entry.embedding = body.question.strip(), body.answer.strip(), None
    db.commit()
    return entry


@router.delete("/review/faq/{fid}", status_code=204)
def faq_delete(fid: int, _: User = Depends(commission_only), db: Session = Depends(get_db)):
    entry = db.get(FaqEntry, fid)
    if entry is None:
        raise HTTPException(404, "Kayıt bulunamadı")
    entry.active = False  # bağlı soru kayıtları bozulmasın diye silinmez, kapatılır
    db.commit()


@router.post("/review/faq/import")
def faq_import(file: UploadFile = File(...), user: User = Depends(commission_only), db: Session = Depends(get_db)):
    """Hocanın geçmiş soru-cevap Excel'i: "Soru" ve "Cevap" sütunları (ya da ilk iki sütun)."""
    data = file.file.read(5 * 1024 * 1024 + 1)
    if len(data) > 5 * 1024 * 1024:
        raise HTTPException(413, "Dosya 5 MB'tan büyük olamaz")
    try:
        pairs = questions.parse_faq_excel(data)
    except Exception:
        raise HTTPException(400, "Excel dosyası okunamadı (.xlsx bekleniyor)")
    existing = {q for (q,) in db.execute(select(FaqEntry.question).where(FaqEntry.active.is_(True)))}
    added = 0
    for question, answer in pairs:
        if question not in existing:
            questions.add_faq(db, question, answer, user, origin="excel")
            existing.add(question)
            added += 1
    db.commit()
    return {"added": added, "skipped": len(pairs) - added}


# ---------------------------------------------------------------- kaynak belgeler

@router.get("/kaynaklar", response_model=list[KaynakOut])
def kaynaklar(_: User = Depends(current_user)):
    return rag.list_sources()


@router.get("/kaynaklar/{name}")
def kaynak_dosyasi(name: str):
    """Kaynak belgeler zaten herkese açık resmi belgeler; yeni sekmede açılabilsin diye giriş istenmez."""
    path = (rag.KAYNAK_DIR / name).resolve()
    if path.parent != rag.KAYNAK_DIR or not path.is_file():
        raise HTTPException(404, "Belge bulunamadı")
    return FileResponse(path, filename=name, content_disposition_type="inline")
