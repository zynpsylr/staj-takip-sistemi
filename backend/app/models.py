import enum
from datetime import date, datetime, timezone

from sqlalchemy import JSON, Boolean, Date, DateTime, Enum, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def now() -> datetime:
    return datetime.now(timezone.utc)


class Role(str, enum.Enum):
    STUDENT = "student"
    COMMISSION = "commission"


class InternshipKind(str, enum.Enum):
    YAZ = "yaz"  # yaz dönemi stajı (EK-1)
    DONEM_ICI = "donem_ici"  # dönem içi staj (EK-1A)


class Status(str, enum.Enum):
    """Başvurunun durumu. Geçişler services/workflow.py içinde tanımlıdır."""

    TASLAK = "taslak"  # öğrenci EK-1'i dolduruyor / imzalatıyor, henüz göndermedi
    HOCA_INCELEMESINDE = "hoca_incelemesinde"
    DUZELTME_ISTENDI = "duzeltme_istendi"
    ONAYLANDI = "onaylandi"
    BUROYA_GONDERILDI = "buroya_gonderildi"
    IMZALI_BELGE_YUKLENDI = "imzali_belge_yuklendi"
    # Faz 3 (defter, sicil fişi, aktarım)
    DEFTER_BEKLENIYOR = "defter_bekleniyor"
    DEFTER_INCELEMEDE = "defter_incelemede"
    DEFTER_DUZELTME_ISTENDI = "defter_duzeltme_istendi"
    STAJ_ONAYLANDI = "staj_onaylandi"
    AKTARILDI = "aktarildi"
    IPTAL = "iptal_edildi"  # öğrencinin iptal talebini komisyon kabul etti


class DocKind(str, enum.Enum):
    EK1 = "ek1"  # Zorunlu Staj Kabul Formu (yaz: EK-1, dönem içi: EK-1A)
    EK2 = "ek2"  # İşsizlik Fonu Katkısı Öğrenci ve İşveren Bilgi Formu (ücretli staj, öğrenci+firma imzalı)
    IMZALI_KABUL = "imzali_kabul"  # komisyonun imzalayıp geri gönderdiği belge
    DEFTER = "defter"
    SICIL = "sicil"
    TRANSKRIPT = "transkript"  # dönem içi stajda OBS transkripti
    RAPOR = "rapor"  # staj sırasında alınan sağlık raporu (birden çok olabilir)


class CalendarKind(str, enum.Enum):
    TATIL = "tatil"  # resmi tatil: iş günü sayılmaz
    ARIFE = "arife"  # yarım gün sayılır
    SINAV = "sinav"  # final / bütünleme: aktif öğrenci staj yapamaz
    DERS = "ders"  # dönem (ders) süresi: yalnızca dönem içi staj kuralları uygulanır


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    full_name: Mapped[str] = mapped_column(String(200))
    role: Mapped[Role] = mapped_column(Enum(Role, native_enum=False))
    email_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    verify_token: Mapped[str | None] = mapped_column(String(100), nullable=True)
    student_no: Mapped[str | None] = mapped_column(String(30), nullable=True)
    reset_token: Mapped[str | None] = mapped_column(String(100), nullable=True)
    reset_expires: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    mail_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)  # tekrar gönderim sınırı
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    applications: Mapped[list["Application"]] = relationship(back_populates="student")


class Application(Base):
    """Bir staj başvurusu. Formdaki alanlar EK-3 Excel sütunlarıyla birebir eşleşir."""

    __tablename__ = "applications"

    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    status: Mapped[Status] = mapped_column(Enum(Status, native_enum=False), default=Status.TASLAK)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)

    # Öğrenci bilgileri (EK-3)
    full_name: Mapped[str] = mapped_column(String(200))
    tc_no: Mapped[str] = mapped_column(String(11))
    department: Mapped[str] = mapped_column(String(100), default="Bilgisayar Mühendisliği")
    student_no: Mapped[str] = mapped_column(String(30))
    phone: Mapped[str] = mapped_column(String(20))
    birth_date: Mapped[date | None] = mapped_column(Date, nullable=True)  # taslakta boş olabilir
    email: Mapped[str] = mapped_column(String(255))

    # Staj bilgileri
    internship_no: Mapped[int] = mapped_column(Integer, default=1)  # 1. veya 2. staj (ya da tek seferde 40 gün)
    kind: Mapped[InternshipKind] = mapped_column(Enum(InternshipKind, native_enum=False))
    start_date: Mapped[date | None] = mapped_column(Date, nullable=True)  # taslakta boş olabilir
    end_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    work_days: Mapped[float] = mapped_column(Float)
    saturday_included: Mapped[bool] = mapped_column(Boolean, default=False)
    # Dönem içi stajda çalışılan hafta günleri (0=Pzt ... 5=Cmt)
    weekdays: Mapped[list[int] | None] = mapped_column(JSON, nullable=True)
    paid: Mapped[bool] = mapped_column(Boolean, default=False)

    # İşletme bilgileri
    company_name: Mapped[str] = mapped_column(String(255))
    company_address: Mapped[str] = mapped_column(Text)
    company_staff_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    company_contact_phone: Mapped[str] = mapped_column(String(30))
    company_field: Mapped[str] = mapped_column(String(255), default="")  # yazılım / donanım faaliyeti
    company_sgk_no: Mapped[str | None] = mapped_column(String(40), nullable=True)  # İşyeri SGK sicil no
    company_fax: Mapped[str | None] = mapped_column(String(30), nullable=True)
    company_email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    engineer_info: Mapped[str | None] = mapped_column(String(255), nullable=True)  # mühendis sayısı ve alanı
    # EK-1'deki "Daha önce kabul edilen staj gün sayıları ve türleri": öğrenci kendisi yazar
    previous_internships: Mapped[str | None] = mapped_column(String(255), nullable=True)
    abroad: Mapped[bool | None] = mapped_column(Boolean, nullable=True, default=False)
    # EK-1 "İşveren veya yetkilisinin" bölümü
    supervisor_name: Mapped[str] = mapped_column(String(200), default="")
    supervisor_title: Mapped[str] = mapped_column(String(200), default="")
    supervisor_email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    supervisor_phone: Mapped[str | None] = mapped_column(String(30), nullable=True)
    # Yalnızca ücretli stajda
    tax_no: Mapped[str | None] = mapped_column(String(20), nullable=True)
    tax_office: Mapped[str | None] = mapped_column(String(100), nullable=True)
    bank_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    iban: Mapped[str | None] = mapped_column(String(34), nullable=True)
    wage: Mapped[str | None] = mapped_column(String(30), nullable=True)  # stajyere ödenecek ücret (TL)

    sicil_received_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    commission_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    checks: Mapped[list[dict] | None] = mapped_column(JSON, nullable=True)
    dispatch_id: Mapped[int | None] = mapped_column(ForeignKey("dispatches.id"), nullable=True)

    student: Mapped[User] = relationship(back_populates="applications")
    documents: Mapped[list["Document"]] = relationship(back_populates="application", cascade="all, delete-orphan")
    events: Mapped[list["StatusEvent"]] = relationship(
        back_populates="application", cascade="all, delete-orphan", order_by="StatusEvent.id"
    )
    requests: Mapped[list["StudentRequest"]] = relationship(
        back_populates="application", cascade="all, delete-orphan", order_by="StudentRequest.id"
    )


class Document(Base):
    __tablename__ = "documents"

    id: Mapped[int] = mapped_column(primary_key=True)
    application_id: Mapped[int] = mapped_column(ForeignKey("applications.id"), index=True)
    kind: Mapped[DocKind] = mapped_column(Enum(DocKind, native_enum=False))
    original_name: Mapped[str] = mapped_column(String(255))
    stored_path: Mapped[str] = mapped_column(String(500))
    content_type: Mapped[str] = mapped_column(String(100))
    uploaded_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    # Staj defterinin özeti; belgeye bağlı olduğu için yeni defter yüklenince yeniden üretilir.
    summary: Mapped[str | None] = mapped_column(Text)
    summary_source: Mapped[str | None] = mapped_column(String(10))
    summary_pages: Mapped[int | None] = mapped_column(Integer)
    active: Mapped[bool] = mapped_column(Boolean, default=True)  # yeniden yüklenince eskisi pasif olur

    application: Mapped[Application] = relationship(back_populates="documents")


class StatusEvent(Base):
    """İşlem geçmişi: kim, ne zaman, hangi durumdan hangisine, hangi notla."""

    __tablename__ = "status_events"

    id: Mapped[int] = mapped_column(primary_key=True)
    application_id: Mapped[int] = mapped_column(ForeignKey("applications.id"), index=True)
    from_status: Mapped[Status | None] = mapped_column(Enum(Status, native_enum=False), nullable=True)
    to_status: Mapped[Status] = mapped_column(Enum(Status, native_enum=False))
    actor_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    application: Mapped[Application] = relationship(back_populates="events")


class RequestKind(str, enum.Enum):
    DEGISIKLIK = "degisiklik"  # onaylanan stajın tarihi ya da işyeri değişecek
    IPTAL = "iptal"
    RAPOR = "rapor"  # staj sırasında alınan sağlık raporu


class RequestStatus(str, enum.Enum):
    BEKLIYOR = "bekliyor"
    KABUL = "kabul"
    RET = "ret"
    GERI_CEKILDI = "geri_cekildi"


class StudentRequest(Base):
    """Onaylanan staj için öğrencinin açtığı talep; kararı komisyon verir."""

    __tablename__ = "student_requests"

    id: Mapped[int] = mapped_column(primary_key=True)
    application_id: Mapped[int] = mapped_column(ForeignKey("applications.id"), index=True)
    kind: Mapped[RequestKind] = mapped_column(Enum(RequestKind, native_enum=False))
    status: Mapped[RequestStatus] = mapped_column(Enum(RequestStatus, native_enum=False), default=RequestStatus.BEKLIYOR)
    reason: Mapped[str] = mapped_column(Text, default="")
    # Yalnızca sağlık raporunda: raporlu günler (ikisi de dahil) ve raporun dosyası
    start: Mapped[date | None] = mapped_column(Date, nullable=True)
    end: Mapped[date | None] = mapped_column(Date, nullable=True)
    document_id: Mapped[int | None] = mapped_column(ForeignKey("documents.id"), nullable=True)
    response: Mapped[str | None] = mapped_column(Text, nullable=True)
    resolved_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    application: Mapped[Application] = relationship(back_populates="requests")


class Dispatch(Base):
    """Staj bürosuna yapılan toplu gönderim (tek e-posta + tek EK-3 Excel)."""

    __tablename__ = "dispatches"

    id: Mapped[int] = mapped_column(primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    sent_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    recipient: Mapped[str] = mapped_column(String(255))
    excel_path: Mapped[str] = mapped_column(String(500))
    application_ids: Mapped[list[int]] = mapped_column(JSON)
    # Büroya giden e-posta (eski gönderimlerde boş)
    subject: Mapped[str | None] = mapped_column(String(255), nullable=True)
    body: Mapped[str | None] = mapped_column(Text, nullable=True)


class CalendarEntry(Base):
    """Akademik takvim ve resmi tatiller. Hoca her yıl günceller."""

    __tablename__ = "calendar_entries"

    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[CalendarKind] = mapped_column(Enum(CalendarKind, native_enum=False))
    start: Mapped[date] = mapped_column(Date)
    end: Mapped[date] = mapped_column(Date)
    label: Mapped[str] = mapped_column(String(200))


class AppSetting(Base):
    """Hocanın siteden değiştirebildiği ayarlar (anahtar/değer). Yoksa .env'deki değer kullanılır."""

    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    value: Mapped[str] = mapped_column(Text)


class Notification(Base):
    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    message: Mapped[str] = mapped_column(Text)
    application_id: Mapped[int | None] = mapped_column(ForeignKey("applications.id"), nullable=True)
    read: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    link: Mapped[str | None] = mapped_column(String(200), nullable=True)  # ör. /asistan?soru=5


class QuestionStatus(str, enum.Enum):
    """Staj asistanına sorulan sorunun durumu."""

    CEVAPLANDI = "cevaplandi"  # asistan cevapladı, hoca henüz bakmadı
    HOCAYA_ILETILDI = "hocaya_iletildi"  # asistan cevaplayamadı ya da öğrenci hocaya sordu
    HOCA_CEVAPLADI = "hoca_cevapladi"
    DOGRULANDI = "dogrulandi"  # hoca asistanın cevabını doğru buldu
    DUZELTILDI = "duzeltildi"  # hoca asistanın cevabını düzeltti
    KONU_DISI = "konu_disi"


class ChatQuestion(Base):
    """Öğrencinin asistana sorduğu soru ve hocanın incelemesi."""

    __tablename__ = "chat_questions"

    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    question: Mapped[str] = mapped_column(Text)
    answer: Mapped[str] = mapped_column(Text, default="")  # asistanın cevabı
    sources: Mapped[list[dict] | None] = mapped_column(JSON, nullable=True)
    ai: Mapped[bool] = mapped_column(Boolean, default=False)
    status: Mapped[QuestionStatus] = mapped_column(Enum(QuestionStatus, native_enum=False), index=True)
    student_note: Mapped[str | None] = mapped_column(Text, nullable=True)  # "hocaya sor" derken eklediği not
    teacher_answer: Mapped[str | None] = mapped_column(Text, nullable=True)
    answered_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    faq_id: Mapped[int | None] = mapped_column(ForeignKey("faq_entries.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class ConversationTurn(Base):
    """Öğrencinin asistandaki konuşmasında görünen bir soru-cevap.

    Konuşma yalnızca bu satırlardan oluşur, öğrenciye aittir ve kendiliğinden silinmez; yalnızca öğrenci
    "Geçmişi sil" ile siler. Sorunun kendisi (ChatQuestion) komisyonun inceleme kaydı olarak kalır.
    """

    __tablename__ = "chat_turns"

    id: Mapped[int] = mapped_column(primary_key=True)
    student_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    question_id: Mapped[int] = mapped_column(ForeignKey("chat_questions.id", ondelete="CASCADE"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, index=True)


class FaqEntry(Base):
    """Komisyonun paylaşılmasına izin verdiği soru-cevap; asistan kaynak olarak kullanır.

    Öğrenci sorusundan otomatik oluşmaz: hoca kişisel bilgi içermeyen metni onaylayarak ekler.
    """

    __tablename__ = "faq_entries"

    id: Mapped[int] = mapped_column(primary_key=True)
    question: Mapped[str] = mapped_column(Text)
    answer: Mapped[str] = mapped_column(Text)
    origin: Mapped[str] = mapped_column(String(20), default="hoca")  # hoca | excel
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    embedding: Mapped[list[float] | None] = mapped_column(JSON, nullable=True)
    embedding_model: Mapped[str | None] = mapped_column(String(100), nullable=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
