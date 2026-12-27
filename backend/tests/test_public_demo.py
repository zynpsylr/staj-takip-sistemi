"""Herkese açık demo: e-posta çıkmaz, örnek kayıtlar oluşur, YZ sınırı ve arayüz sunumu."""
import smtplib
from datetime import date

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app import demo_data
from app.config import get_settings
from app.db import SessionLocal
from app.models import Application, User
from app.seed import seed_demo_users
from app.services import ai_quota, mail
from app.web import serve_frontend
from conftest import OUTBOX

PDF = ("imzali.pdf", b"%PDF-1.4 deneme", "application/pdf")


@pytest.fixture()
def demo(client, monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "demo_mode", True)
    monkeypatch.setattr(s, "public_demo", True)
    # Yanlışlıkla SMTP ayarlanmış olsa bile hiçbir şey gönderilmemeli
    monkeypatch.setattr(s, "smtp_host", "smtp.gmail.com")

    def fail(*_, **__):
        raise AssertionError("demo e-posta göndermemeli")
    monkeypatch.setattr(smtplib, "SMTP", fail)
    monkeypatch.setattr(smtplib, "SMTP_SSL", fail)
    with SessionLocal() as db:
        seed_demo_users(db)
        assert demo_data.seed_demo_data(db)
    return client


def as_role(client, role):
    r = client.post("/api/auth/dev-login", json={"role": role})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_ornek_kayitlar_bir_kez_olusur_ve_belgeleri_acilir(demo):
    with SessionLocal() as db:
        assert not demo_data.seed_demo_data(db)
        assert db.scalar(select(func.count()).select_from(Application)) == len(demo_data.RECORDS)
    hoca = as_role(demo, "commission")
    apps = demo.get("/api/review/applications", headers=hoca).json()
    assert len(apps) == len(demo_data.RECORDS)
    for a in apps:
        assert a["documents"] and a["checks"]
        for d in a["documents"]:
            r = demo.get(f"/api/documents/{d['id']}", headers=hoca)
            assert r.status_code == 200 and r.content.startswith(b"%PDF")
    d = demo.get("/api/review/dispatches", headers=hoca).json()[0]
    assert demo.get(f"/api/review/dispatches/{d['id']}/excel", headers=hoca).status_code == 200
    mine = demo.get("/api/applications", headers=as_role(demo, "student")).json()
    assert [a["status"] for a in mine] == ["buroya_gonderildi"]


@pytest.mark.parametrize("day", [date(2026, 12, 27), date(2027, 6, 1), date(2027, 6, 20), date(2027, 8, 1), date(2027, 9, 1)])
def test_ornek_tarihler_bugune_gore(day):
    nxt, last = demo_data.next_summer(day), demo_data.last_summer(day)
    assert nxt.weekday() == last.weekday() == 0
    assert (nxt - day).days >= 30 and (day - last).days >= 45


def test_hoca_onaylar_ve_buroya_gonderir_ama_eposta_cikmaz(demo):
    before = set(OUTBOX.glob("*.eml"))
    hoca = as_role(demo, "commission")
    apps = demo.get("/api/review/applications", headers=hoca).json()
    waiting = next(a for a in apps if a["status"] == "hoca_incelemesinde")
    r = demo.post(f"/api/review/applications/{waiting['id']}/approve", headers=hoca, files={"file": PDF})
    assert r.status_code == 200, r.text
    assert demo.get("/api/review/dispatch/preview", headers=hoca, params={"ids": waiting["id"]}).json()["mode"] == "outbox"
    r = demo.post("/api/review/dispatch", headers=hoca,
                  json={"application_ids": [waiting["id"]], "recipient": "baskasi@example.com"})
    assert r.status_code == 201, r.text
    assert set(OUTBOX.glob("*.eml")) == before


def test_kayit_dogrulama_baglantisi_ekranda(demo):
    body = {"email": "202313709074@ogr.balikesir.edu.tr", "password": "sifre12345", "full_name": "Deneme"}
    r = demo.post("/api/auth/register", json=body).json()
    assert not r["sent"] and "gönderilmez" in r["message"]
    token = r["verify_url"].split("token=")[1]
    assert demo.post("/api/auth/verify", params={"token": token}).status_code == 200
    assert demo.post("/api/auth/login", data={"username": body["email"], "password": body["password"]}).status_code == 200


def test_eposta_vaat_edilmez(demo):
    assert demo.get("/api/auth/mail-mode").json() == {"mode": "demo"}
    assert demo.get("/api/auth/demo").json()["public"] is True
    for path in ("resend-verification", "forgot-password"):
        r = demo.post(f"/api/auth/{path}", json={"email": "ogrenci@ogr.balikesir.edu.tr"})
        assert r.status_code == 200 and "gönderilme" in r.json()["message"]
    with SessionLocal() as db:
        assert db.scalar(select(User).where(User.reset_token.is_not(None))) is None


def test_normal_kurulumda_baglanti_cevapta_yok(client):
    r = client.post("/api/auth/register", json={"email": "202313709075@ogr.balikesir.edu.tr", "password": "sifre12345",
                                                "full_name": "Deneme"})
    assert r.status_code == 201 and "verify_url" not in r.json()
    assert mail.mail_mode() == "outbox"


def test_yz_gunluk_sinir(client, monkeypatch):
    from app.services import rag
    s = get_settings()
    for key, value in {"ai_provider": "openai", "openai_api_key": "test-placeholder", "rag_embedding_model": "",
                       "ai_daily_limit": 1}.items():
        monkeypatch.setattr(s, key, value)
    monkeypatch.setattr(ai_quota, "_day", None)
    calls = []
    monkeypatch.setattr(rag, "llm_answer", lambda *a, **k: calls.append(1) or "DURUM: CEVAP\n\n40 gün [1].")
    rag.reset_kb()
    try:
        assert rag.answer("Kaç gün staj yapmalıyım?", [])["ai"]
        second = rag.answer("Kaç gün staj yapmalıyım?", [])
    finally:
        rag.reset_kb()
    assert not second["ai"] and "kota" in second["answer"] and second["sources"]
    assert len(calls) == 1
    with pytest.raises(ai_quota.QuotaExceeded):
        ai_quota.use()


def test_arayuz_ayni_adresten_sunulur(tmp_path):
    root = tmp_path / "web"
    (root / "assets").mkdir(parents=True)
    (root / "index.html").write_text("arayuz")
    (root / "assets" / "a.js").write_text("js")
    (tmp_path / "gizli.txt").write_text("gizli")
    app = FastAPI()
    serve_frontend(app, root)
    c = TestClient(app)
    assert c.get("/").text == c.get("/basvuru/5").text == "arayuz"
    assert c.get("/assets/a.js").text == "js"
    assert c.get("/api/yok").status_code == c.get("/assets/yok.js").status_code == 404
    assert "gizli" not in c.get("/%2e%2e/gizli.txt").text
