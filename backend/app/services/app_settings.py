"""Hocanın siteden değiştirdiği değerler (büronun son kullanılan adresi). Kayıt yoksa .env'deki varsayılan kullanılır."""

from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import AppSetting

BUREAU_EMAIL = "staj_burosu_email"


def bureau_email(db: Session) -> str:
    row = db.get(AppSetting, BUREAU_EMAIL)
    return row.value if row else get_settings().staj_burosu_email


def set_bureau_email(db: Session, email: str) -> None:
    row = db.get(AppSetting, BUREAU_EMAIL)
    if row:
        row.value = email
    else:
        db.add(AppSetting(key=BUREAU_EMAIL, value=email))
