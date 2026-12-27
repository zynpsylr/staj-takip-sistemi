import os
import re
import tempfile
from datetime import date
from pathlib import Path

import pytest

_tmp = Path(tempfile.mkdtemp())
os.environ.update({
    "DATABASE_URL": os.environ.get("TEST_DATABASE_URL", f"sqlite:///{_tmp / 'test.db'}"),
    "UPLOAD_DIR": str(_tmp / "uploads"),
    "OUTBOX_DIR": str(_tmp / "outbox"),
    "COMMISSION_EMAILS": "hoca@balikesir.edu.tr",
    "CALENDAR_AUTO": "false",  # testler üniversitenin sitesine bağlanmaz
    # Eski testler adı olan adresler kullanır (ali@...); numaralı adres kuralı test_account.py'de denenir.
    "STUDENT_EMAIL_NUMBER_REQUIRED": "false",
    "MAIL_REDIRECT_TO": "",
    "SMTP_HOST": "",
    # Geliştiricinin backend/.env dosyasındaki YZ ayarları (ör. Gemini) testleri etkilemesin:
    # ortam değişkenleri .env'den önce gelir, bu yüzden varsayılanlar burada açıkça verilir.
    "AI_PROVIDER": "mock",
    "OPENAI_API_KEY": "",
    "OPENAI_MODEL": "gpt-4.1-mini",
    "AI_BASE_URL": "https://api.openai.com/v1",
    "OPENAI_PDF_ENABLED": "false",
    "RAG_EMBEDDING_MODEL": "text-embedding-3-small",
    "RAG_CHAT_MODEL": "",
    "DEMO_MODE": "false",
    "PUBLIC_DEMO": "false",
    "MAIL_RELAY_URL": "",
    "AI_DAILY_LIMIT": "0",
    "SECRET_KEY": "test-anahtari-en-az-otuz-iki-karakter-uzunlugunda",
})

from fastapi.testclient import TestClient  # noqa: E402

from app.db import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.seed import seed_calendar  # noqa: E402

OUTBOX = _tmp / "outbox"


@pytest.fixture()
def client(monkeypatch):
    from app.services import submission_policy
    monkeypatch.setattr(submission_policy, "today", lambda: date(2026, 7, 1))
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        seed_calendar(db)
    with TestClient(app) as c:
        yield c


def latest_verify_token() -> str:
    files = sorted(OUTBOX.glob("*.eml"), key=lambda p: p.stat().st_mtime)
    for f in reversed(files):
        m = re.search(r"token=([\w-]+)", f.read_text(errors="ignore"))
        if m:
            return m.group(1)
    raise AssertionError("doğrulama e-postası yok")


def login(client, email: str, password: str = "sifre12345", name: str = "Test Kişi") -> dict:
    r = client.post("/api/auth/register", json={"email": email, "password": password, "full_name": name})
    assert r.status_code == 201, r.text
    assert client.post("/api/auth/verify", params={"token": latest_verify_token()}).status_code == 200
    r = client.post("/api/auth/login", data={"username": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}
