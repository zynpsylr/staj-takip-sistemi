from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from .models import CalendarKind, DocKind, InternshipKind, Role, Status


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
    birth_date: date
    email: EmailStr
    internship_no: int = Field(1, ge=1, le=2)
    kind: InternshipKind
    start_date: date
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
    uploaded_at: datetime
    active: bool


class EventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    from_status: Status | None
    to_status: Status
    note: str | None
    created_at: datetime


class ApplicationOut(ApplicationIn):
    model_config = ConfigDict(from_attributes=True)
    id: int
    status: Status
    status_label: str = ""
    end_date: date
    created_at: datetime
    submitted_at: datetime | None = None
    commission_note: str | None
    checks: list[dict] | None
    documents: list[DocumentOut] = []
    events: list[EventOut] = []


class ReviewIn(BaseModel):
    note: str | None = None


class TransferIn(BaseModel):
    application_ids: list[int] = Field(min_length=1)


class DefterSummaryOut(BaseModel):
    pages: int
    summary: str
    source: str  # "yz" ya da "basit"


class DispatchIn(BaseModel):
    application_ids: list[int] = Field(min_length=1)
    recipient: EmailStr | None = None


class DispatchOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    created_at: datetime
    recipient: str
    application_ids: list[int]


class CalendarIn(BaseModel):
    kind: CalendarKind
    start: date
    end: date
    label: str


class CalendarOut(CalendarIn):
    model_config = ConfigDict(from_attributes=True)
    id: int


class EndDateOut(BaseModel):
    end_date: date
    earliest_summer_start: date | None = None


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    message: str
    application_id: int | None
    read: bool
    created_at: datetime
