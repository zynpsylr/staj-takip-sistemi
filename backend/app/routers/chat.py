"""Staj asistanı (RAG chatbot) uçları."""
import logging
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Role, User
from ..security import current_user
from ..services import rag
from ..services.student_context import student_summary

router = APIRouter(prefix="/api", tags=["asistan"])
log = logging.getLogger(__name__)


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


class KaynakOut(BaseModel):
    file: str
    title: str
    chunks: int


@router.post("/chat", response_model=ChatOut)
def chat(body: ChatIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    message = body.message.strip()
    if not message:
        raise HTTPException(422, "Soru boş olamaz")
    try:
        # Öğrenci kendi stajlarını sorabilsin diye kayıt özeti eklenir (kişisel kimlik/banka bilgisi içermez).
        student = student_summary(db, user) if user.role == Role.STUDENT else None
        return rag.answer(message, [t.model_dump() for t in body.history], student)
    except Exception:
        log.exception("Staj asistanı cevap üretemedi")
        raise HTTPException(503, "Asistan şu an cevap veremiyor. Biraz sonra tekrar dene.")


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
