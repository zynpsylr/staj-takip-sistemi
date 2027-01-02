"""Herkese açık demo (PUBLIC_DEMO) için örnek kayıtlar. Kişiler, işyerleri ve belgeler kurgusaldır.

Ücretsiz sunucuda veritabanı her uykuda silindiği için boş veritabanı açılışta bununla doldurulur.
Tarihler bugüne göre hesaplanır; e-posta gönderilmez ve yapay zekâ çağrılmaz.
"""

from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .config import get_settings
from .models import (Application, ChatQuestion, Dispatch, DocKind, Document, InternshipKind, Notification, QuestionStatus,
                     RequestKind, RequestStatus, Role, Status as S, StatusEvent, StudentRequest, User)
from .seed import DEMO_ACCOUNTS
from .services import calendar as cal
from .services import workflow
from .services.ai import unknown_checks
from .services.checks import run_rule_checks
from .services.excel import write_ek3
from .services.forms import fill_ek1
from .services.ornek_belgeler import commission_signed, company_signed, defter, transkript
from .services.review import load_periods

STEPS = {
    S.HOCA_INCELEMESINDE: [S.TASLAK, S.HOCA_INCELEMESINDE],
    S.ONAYLANDI: [S.TASLAK, S.HOCA_INCELEMESINDE, S.ONAYLANDI],
    S.BUROYA_GONDERILDI: [S.TASLAK, S.HOCA_INCELEMESINDE, S.ONAYLANDI, S.BUROYA_GONDERILDI],
    S.DEFTER_INCELEMEDE: [S.TASLAK, S.HOCA_INCELEMESINDE, S.ONAYLANDI, S.BUROYA_GONDERILDI, S.DEFTER_INCELEMEDE],
    S.STAJ_ONAYLANDI: [S.TASLAK, S.HOCA_INCELEMESINDE, S.ONAYLANDI, S.BUROYA_GONDERILDI, S.DEFTER_INCELEMEDE,
                       S.STAJ_ONAYLANDI],
}
BY_COMMISSION = {S.ONAYLANDI, S.BUROYA_GONDERILDI, S.STAJ_ONAYLANDI}
AFTER_INTERNSHIP = {S.DEFTER_INCELEMEDE, S.STAJ_ONAYLANDI}

# (öğrenci, işyeri, faaliyet alanı, durum); öğrencisi None olan kayıt demo öğrenci hesabınındır.
RECORDS = [
    (None, "Örnek Yazılım A.Ş.", "Yazılım geliştirme", S.BUROYA_GONDERILDI),
    ("Ayşe Örnek", "Deneme Bilişim Ltd. Şti.", "Web ve mobil uygulama", S.HOCA_INCELEMESINDE),
    ("Mehmet Örnek", "Kurgu Teknoloji A.Ş.", "Gömülü sistemler", S.HOCA_INCELEMESINDE),
    ("Elif Örnek", "Numune Veri Çözümleri", "Veri analizi", S.ONAYLANDI),
    ("Can Örnek", "Örnek Oyun Stüdyosu", "Oyun geliştirme", S.DEFTER_INCELEMEDE),
    ("Deniz Örnek", "Deneme Siber Güvenlik", "Ağ güvenliği", S.STAJ_ONAYLANDI),
]


def summer_start(year: int) -> date:
    """Temmuzun ilk haftasından sonraki pazartesi: bütünlemelerden sonra başlayan yaz stajı."""
    d = date(year, 7, 5)
    return d + timedelta(days=-d.weekday() % 7)


def next_summer(today: date) -> date:
    start = summer_start(today.year)
    return start if start - today >= timedelta(days=30) else summer_start(today.year + 1)


def last_summer(today: date) -> date:
    start = summer_start(today.year)
    return start if today - start >= timedelta(days=45) else summer_start(today.year - 1)


def recent_internship(today: date, periods: list[cal.Period]) -> tuple[InternshipKind, date, list[int] | None]:
    """Yeni bitmiş staj: defterin teslim süresi (izleyen yarıyılın ilk 30 günü) dolmamış olsun. Yaz stajı eskidiyse dönem içi staj."""
    start = last_summer(today)
    if 3 <= (today - cal.compute_end_date(start, 20, periods)).days <= 40:
        return InternshipKind.YAZ, start, None
    weekdays = [0, 1, 2]
    start = today - timedelta(days=today.weekday() + 28)
    while cal.compute_end_date(start, 20, periods, False, weekdays) > today - timedelta(days=3):
        start -= timedelta(days=7)
    return InternshipKind.DONEM_ICI, start, weekdays


def _at(day: date, hour: int = 9) -> datetime:
    return datetime.combine(day, time(hour), timezone.utc)


def _student(db: Session, name: str | None, i: int) -> User:
    if name is None:
        email = next(email for _, email, _, role, _ in DEMO_ACCOUNTS if role == Role.STUDENT)
        return db.scalar(select(User).where(User.email == email))
    number = f"20210000000{i}"
    # Şifre özeti geçersizdir: bu hesaplarla giriş yapılamaz.
    # Adres example.com'dadır: numara gerçek bir öğrenciye denk gelse bile e-posta gidemez.
    user = User(email=f"{number}@example.com", full_name=name, role=Role.STUDENT,
                student_no=number, email_verified=True, password_hash="!")
    db.add(user)
    db.flush()
    return user


def _attach(db: Session, app: Application, kind: DocKind, name: str, data: bytes, by: User, when: datetime) -> None:
    folder = get_settings().upload_dir / str(app.id)
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{kind.value}-ornek.pdf"
    path.write_bytes(data)
    db.add(Document(application=app, kind=kind, original_name=name, stored_path=str(path),
                    content_type="application/pdf", uploaded_by=by.id, uploaded_at=when))


def _add(db: Session, i: int, hoca: User, today: date, periods: list[cal.Period]) -> Application:
    name, company, field, status = RECORDS[i]
    student = _student(db, name, i)
    past = status in AFTER_INTERNSHIP or status == S.BUROYA_GONDERILDI
    kind, weekdays = InternshipKind.YAZ, None
    if status in (S.BUROYA_GONDERILDI, S.DEFTER_INCELEMEDE):
        kind, start, weekdays = recent_internship(today, periods)
    else:
        start = last_summer(today) if past else next_summer(today)
    end = cal.compute_end_date(start, 20, periods, False, weekdays)
    first = start - timedelta(days=45) if past else today - timedelta(days=5)
    app = Application(
        student_id=student.id, full_name=student.full_name, tc_no="10000000146", student_no=student.student_no,
        phone="05000000000", birth_date=date(2003, 1, 1 + i), email=student.email, internship_no=1,
        kind=kind, weekdays=weekdays, start_date=start, end_date=end, work_days=20, company_name=company,
        company_address="Örnek Mah. Deneme Sok. No:1 Balıkesir", company_staff_count=20 + 5 * i,
        company_contact_phone="02660000000", company_field=field, engineer_info="3 bilgisayar mühendisi",
        supervisor_name="Örnek Yetkili", supervisor_title="Yazılım Müdürü", status=S.TASLAK,
        created_at=_at(first), submitted_at=_at(first + timedelta(days=1)),
    )
    db.add(app)
    db.flush()

    previous = None
    for n, step in enumerate(STEPS[status]):
        day = first + timedelta(days=n)
        if step in AFTER_INTERNSHIP:
            # Bekleyen defter yeni gelmiş görünsün; tamamlanan staj ise geçmişte kalır
            day = (today - timedelta(days=2)) if status == S.DEFTER_INCELEMEDE else end + timedelta(days=n)
        actor = hoca if step in BY_COMMISSION else student
        db.add(StatusEvent(application=app, from_status=previous, to_status=step, actor_id=actor.id, created_at=_at(day)))
        previous = step
    app.status, app.updated_at = status, _at(day)
    if step in workflow.TO_COMMISSION:
        db.add(Notification(user_id=hoca.id, application_id=app.id, created_at=_at(day),
                            message=workflow.TO_COMMISSION[step].format(name=workflow.app_title(app), no=app.student_no)))

    signed = company_signed(fill_ek1(app, "Yok"))
    _attach(db, app, DocKind.EK1, "EK-1A_ornek.pdf" if weekdays else "EK-1_ornek.pdf", signed, student, _at(first))
    if kind == InternshipKind.DONEM_ICI:
        _attach(db, app, DocKind.TRANSKRIPT, "transkript_ornek.pdf", transkript(app.full_name, app.student_no), student,
                _at(first))
    if S.ONAYLANDI in STEPS[status]:
        _attach(db, app, DocKind.IMZALI_KABUL, "komisyon_onayli_ornek.pdf", commission_signed(signed), hoca,
                _at(first + timedelta(days=2)))
    if status in AFTER_INTERNSHIP:
        worked = [d for d in (start + timedelta(days=n) for n in range((end - start).days + 1))
                  if cal.day_value(d, periods, False, weekdays)][:20]
        _attach(db, app, DocKind.DEFTER, "staj_defteri_ornek.pdf",
                defter(app.full_name, app.student_no, company, start, worked), student, _at(day))
        app.sicil_received_at = _at(day)
    s = get_settings()
    rules = run_rule_checks(app, periods, first, False, 0, s.required_days_per_internship, s.total_required_days)
    visual = unknown_checks("Örnek kayıtta YZ ön kontrolü çalıştırılmaz; belgeyi hoca incelemeli.")
    app.checks = [c.dict() for c in sorted(rules + visual, key=lambda c: c.no)]
    return app


def _dispatch(db: Session, apps: list[Application], hoca: User) -> None:
    from .routers.commission import bureau_mail

    s = get_settings()
    subject, body = bureau_mail(apps)
    excel = s.upload_dir / "gonderimler" / f"EK-3_ornek-{apps[0].id}.xlsx"
    write_ek3(apps, excel)
    sent = next(e.created_at for e in apps[0].events if e.to_status == S.BUROYA_GONDERILDI)
    d = Dispatch(sent_by=hoca.id, recipient=s.staj_burosu_email, excel_path=str(excel), created_at=sent,
                 application_ids=[a.id for a in apps], subject=subject, body=body)
    db.add(d)
    db.flush()
    for a in apps:
        a.dispatch_id = d.id


def seed_demo_data(db: Session, today: date | None = None) -> bool:
    """Hiç başvuru yoksa örnek kayıtları ekler. Eklediyse True döner."""
    if db.scalar(select(func.count()).select_from(Application)):
        return False
    today = today or date.today()
    hoca = db.scalar(select(User).where(User.role == Role.COMMISSION).order_by(User.id))
    periods = load_periods(db)
    apps = [_add(db, i, hoca, today, periods) for i in range(len(RECORDS))]
    db.flush()
    for a in apps:
        db.refresh(a)
    for a in apps:  # stajların tarihleri farklı olduğu için her biri ayrı gönderimdir
        if S.BUROYA_GONDERILDI in STEPS[a.status]:
            _dispatch(db, [a], hoca)
    # Hocanın önünde bir değişiklik talebi de görünsün
    a = next(a for a in apps if a.status == S.ONAYLANDI)
    when = _at(today - timedelta(days=1))
    db.add(StudentRequest(application=a, kind=RequestKind.DEGISIKLIK, status=RequestStatus.BEKLIYOR, created_at=when,
                          reason="İşyeri stajın bir hafta sonra başlamasını istiyor. Yalnızca tarihler değişecek."))
    db.add(StatusEvent(application=a, from_status=a.status, to_status=a.status, actor_id=a.student_id,
                       note="Değişiklik talebi gönderildi", created_at=when))
    db.add(ChatQuestion(student_id=apps[1].student_id, status=QuestionStatus.HOCAYA_ILETILDI, ai=False, answer="",
                        question="Stajımı iki farklı şirkette 10'ar gün olarak yapabilir miyim?"))
    db.commit()
    return True
