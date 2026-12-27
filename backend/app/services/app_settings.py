"""Hocanın siteden değiştirdiği değerler (büronun son kullanılan adresi). Kayıt yoksa .env'deki varsayılan kullanılır."""

import json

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


CALENDAR_LINKS = "takvim_baglantilari"


def get_json(db: Session, key: str, default):
    row = db.get(AppSetting, key)
    if row is None:
        return default
    try:
        return json.loads(row.value)
    except ValueError:
        return default


def set_json(db: Session, key: str, value) -> None:
    row = db.get(AppSetting, key)
    text = json.dumps(value, ensure_ascii=False)
    if row:
        row.value = text
    else:
        db.add(AppSetting(key=key, value=text))
