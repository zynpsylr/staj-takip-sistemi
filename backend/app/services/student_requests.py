"""Onaylanan stajda öğrencinin değişiklik, iptal ve sağlık raporu talepleri."""

from datetime import date, timedelta

from ..models import Application, RequestKind, RequestStatus, Status as S, StudentRequest
from . import calendar as cal
from . import submission_policy

# Hoca onayladı, defter henüz gönderilmedi
OPEN_STATUSES = (S.ONAYLANDI, S.BUROYA_GONDERILDI, S.IMZALI_BELGE_YUKLENDI, S.DEFTER_BEKLENIYOR)

NAMES = {RequestKind.DEGISIKLIK: "Değişiklik talebi", RequestKind.IPTAL: "İptal talebi",
         RequestKind.RAPOR: "Sağlık raporu"}


def pending(app: Application) -> StudentRequest | None:
    return next((r for r in app.requests if r.status == RequestStatus.BEKLIYOR), None)


def problem(app: Application, kind: RequestKind) -> str | None:
    """Talep şu an açılamıyorsa öğrenciye gösterilecek neden."""
    if app.status not in OPEN_STATUSES or app.start_date is None or app.end_date is None:
        return "Bu talep yalnızca onaylanmış ve defteri gönderilmemiş staj için açılır."
    if pending(app):
        return "Bekleyen bir talebin var. Önce onun sonuçlanmasını bekle ya da onu geri çek."
    today = submission_policy.today()
    if kind == RequestKind.DEGISIKLIK and today >= app.start_date:
        return "Değişiklik talebi staj başlamadan önce açılır."
    if kind == RequestKind.IPTAL and today > app.end_date:
        return "Biten staj iptal edilemez."
    if kind == RequestKind.RAPOR and today < app.start_date:
        return "Sağlık raporu staj başladıktan sonra bildirilir."
    return None


def _work_weekdays(app: Application) -> list[int] | None:
    return app.weekdays if app.kind.value == "donem_ici" else None


def _days(request: StudentRequest) -> set[date]:
    return {request.start + timedelta(days=n) for n in range((request.end - request.start).days + 1)}


def missed_days(app: Application, request: StudentRequest, periods: list[cal.Period]) -> float:
    """Raporun staj gününe denk gelen iş günleri (stajdan sayılmaz)."""
    wd = _work_weekdays(app)
    return sum(cal.day_value(d, periods, app.saturday_included, wd) for d in _days(request)
               if app.start_date <= d <= app.end_date)


def suggested_end(app: Application, request: StudentRequest, periods: list[cal.Period]) -> date:
    """Bu ve daha önce kabul edilen raporların günleri sayılmadan iş günlerinin dolduğu tarih."""
    off = _days(request)
    for r in app.requests:
        if r.kind == RequestKind.RAPOR and r.status == RequestStatus.KABUL:
            off |= _days(r)
    wd, total, d = _work_weekdays(app), 0.0, app.start_date
    for _ in range(3660):
        if d not in off:
            total += cal.day_value(d, periods, app.saturday_included, wd)
        if total >= app.work_days:
            return max(d, app.end_date)
        d += timedelta(days=1)
    return app.end_date
