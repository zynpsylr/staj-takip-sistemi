from typing import Annotated, Literal
from datetime import date, datetime, timezone

from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, Field, StringConstraints, field_validator

from .models import CalendarKind, DocKind, InternshipKind, RequestKind, RequestStatus, Role, Status

# SQLite saat dilimini saklamaz: dilimsiz dönen saatler UTC'dir ve öyle işaretlenir.
UtcDatetime = Annotated[datetime, AfterValidator(lambda v: v if v.tzinfo else v.replace(tzinfo=timezone.utc))]


class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8)
    full_name: str = Field(min_length=3)
    student_no: str | None = None


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    email: str
    full_name: str
    role: Role
    student_no: str | None


class ApplicationIn(BaseModel):
    """Taslak kaydı eksik alanlarla yapılabilir; eksikler gönderirken kontrol edilir."""
    full_name: str = ""
    tc_no: str = ""
    department: str = "Bilgisayar Mühendisliği"
    student_no: str = ""
    phone: str = ""
    birth_date: date | None = None
    email: EmailStr | Literal[""] = ""
    internship_no: int = Field(1, ge=1, le=2)
    kind: InternshipKind
    start_date: date | None = None
    work_days: float = Field(gt=0, le=60)
    saturday_included: bool = False
    weekdays: list[int] | None = None
    paid: bool = False
    company_name: str = ""
    company_address: str = ""
    company_staff_count: int | None = None
    company_contact_phone: str = ""
    company_field: str = ""
    company_fax: str | None = None
    company_sgk_no: str | None = None
    company_email: str | None = None
    engineer_info: str | None = None
    previous_internships: str | None = None
    abroad: bool | None = False
    supervisor_name: str = ""
    supervisor_title: str = ""
    supervisor_email: str | None = None
    supervisor_phone: str | None = None
    tax_no: str | None = None
    tax_office: str | None = None
    bank_name: str | None = None
    iban: str | None = None
    wage: str | None = None


class DocumentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    kind: DocKind
    original_name: str
    uploaded_at: UtcDatetime
    active: bool


class EventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    from_status: Status | None
    to_status: Status
    note: str | None
    created_at: UtcDatetime


class StudentRequestOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    kind: RequestKind
    status: RequestStatus
    reason: str
    start: date | None
    end: date | None
    document_id: int | None
    response: str | None
    created_at: UtcDatetime
    resolved_at: UtcDatetime | None
    # Bekleyen sağlık raporunda komisyona gösterilir: sayılmayacak iş günü ve önerilen yeni bitiş
    missed_days: float | None = None
    suggested_end: date | None = None


class RequestIn(BaseModel):
    kind: Literal[RequestKind.DEGISIKLIK, RequestKind.IPTAL]
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


class RequestDecisionIn(BaseModel):
    accept: bool
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] | None = None
    end_date: date | None = None  # sağlık raporu kabul edilirken stajın yeni bitişi


class ApplicationOut(ApplicationIn):
    model_config = ConfigDict(from_attributes=True)
    id: int
    status: Status
    status_label: str = ""
    end_date: date | None
    created_at: UtcDatetime
    submitted_at: UtcDatetime | None = None
    sicil_received_at: UtcDatetime | None = None
    commission_note: str | None
    bureau_state: str | None = None  # yalnızca komisyona: "bekliyor" | "gonderildi"
    checks: list[dict] | None
    documents: list[DocumentOut] = []
    events: list[EventOut] = []
    requests: list[StudentRequestOut] = []
    handover_deadline: date | None = None  # defter ve sicil fişinin son günü; izleyen yarıyıl takvimde yoksa boş


class CompletedInternshipOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    full_name: str
    student_no: str
    internship_no: int
    company_name: str
    start_date: date
    end_date: date
    work_days: float
    status: Status
    sicil_received_at: UtcDatetime


class ReviewIn(BaseModel):
    note: str | None = None


class RevisionIn(ReviewIn):
    document_ids: list[int] = []  # öğrencinin düzeltmesi istenen belgeler


class DefterSummaryOut(BaseModel):
    pages: int
    summary: str
    source: str  # "yz" ya da "basit"
    can_refresh: bool = False  # YZ bağlıysa yeniden özetlenebilir


class DispatchIn(BaseModel):
    application_ids: list[int] = Field(min_length=1)
    recipient: EmailStr | None = None
    # Hocanın gönderim penceresinde düzenlediği metin; verilmezse hazır metin gider. Konu tek satırdır.
    subject: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255,
                                              pattern=r"^[^\r\n]+$")] | None = None
    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20000)] | None = None


class DispatchPreviewOut(BaseModel):
    recipient: EmailStr
    mode: Literal["smtp", "outbox"]
    subject: str
    body: str
    student_list: str  # body içindeki öğrenci satırları; seçim değişince arayüz yalnızca bunları yeniler


class DispatchOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    created_at: UtcDatetime
    recipient: str
    application_ids: list[int]


class DispatchMailOut(BaseModel):
    recipient: str
    created_at: UtcDatetime
    subject: str | None
    body: str | None
    attachment: str
    students: list[str]


class CalendarIn(BaseModel):
    kind: CalendarKind
    start: date
    end: date
    label: str = Field(min_length=1, max_length=200)

    @field_validator("label")
    @classmethod
    def _strip_label(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Ad boş olamaz")
        return v


class CalendarOut(CalendarIn):
    model_config = ConfigDict(from_attributes=True)
    id: int


class DeliveryTimingOut(BaseModel):
    days_left: int
    state: Literal["normal", "esnek", "kapali"]
    normal_deadline: date
    final_deadline: date


class EndDateOut(BaseModel):
    end_date: date
    earliest_summer_start: date | None = None
    delivery: DeliveryTimingOut


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    message: str
    application_id: int | None
    read: bool
    created_at: UtcDatetime
    link: str | None = None
