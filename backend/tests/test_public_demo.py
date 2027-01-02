"""Herkese açık demo: e-posta çıkmaz, örnek kayıtlar oluşur, YZ sınırı ve arayüz sunumu."""
import logging
import re
import smtplib
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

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


@pytest.mark.parametrize("day", [date(2026, 8, 25), date(2026, 9, 20), date(2026, 12, 27), date(2027, 2, 10), date(2027, 7, 10)])
def test_ornek_ogrencinin_defter_suresi_gecmemis(client, day):
    from app.services.review import load_periods
    from app.services.submission_policy import handover_deadline
    with SessionLocal() as db:
        periods = load_periods(db)
    kind, start, weekdays = demo_data.recent_internship(day, periods)
    end = demo_data.cal.compute_end_date(start, 20, periods, False, weekdays)
    assert start.weekday() == 0 and end < day
    due = handover_deadline(end, periods)  # 2027 güz yarıyılı başlangıç takviminde yok
    assert due is None or (due - day).days >= 15
    assert (kind.value == "donem_ici") == bool(weekdays)


def test_ornek_ogrencinin_asistan_ozetinde_gecmis_son_tarih_yok(demo):
    from app.services.student_context import student_summary
    with SessionLocal() as db:
        summary = student_summary(db, db.scalar(select(User).where(User.email == "ogrenci@ogr.balikesir.edu.tr")))
    assert "son teslim" in summary and "bu tarih geçti" not in summary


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
    assert not r["sent"] and "gönderilemedi" in r["message"]
    token = r["verify_url"].split("token=")[1]
    assert demo.post("/api/auth/verify", params={"token": token}).status_code == 200
    assert demo.post("/api/auth/login", data={"username": body["email"], "password": body["password"]}).status_code == 200


def test_eposta_vaat_edilmez(demo):
    assert demo.get("/api/auth/mail-mode").json() == {"mode": "demo"}
    assert demo.get("/api/auth/demo").json()["public"] is True
    for path in ("resend-verification", "forgot-password"):
        r = demo.post(f"/api/auth/{path}", json={"email": "ogrenci@ogr.balikesir.edu.tr"})
        assert r.status_code == 200 and "gönderil" in r.json()["message"]
    with SessionLocal() as db:
        assert db.scalar(select(User).where(User.reset_token.is_not(None))) is None


@pytest.fixture()
def relay(demo, monkeypatch):
    """Sahte Apps Script: gönderilenleri toplar, cevabı test değiştirir."""
    state = {"sent": [], "reply": httpx.Response(200, json={"ok": True})}

    def post(url, json, **_):
        state["sent"].append(json)
        if isinstance(state["reply"], Exception):
            raise state["reply"]
        return state["reply"]
    monkeypatch.setattr(get_settings(), "mail_relay_url", "https://script.google.com/macros/s/gizli/exec")
    monkeypatch.setattr(mail.httpx, "post", post)
    monkeypatch.setattr(mail, "_relay_day", None)
    return state


NEW = {"email": "202313709074@ogr.balikesir.edu.tr", "password": "sifre12345", "full_name": "http://kotu.example"}


def test_aktariciyla_dogrulama_ve_sifre_epostasi_gider(demo, relay):
    r = demo.post("/api/auth/register", json=NEW).json()
    assert r["sent"] and "verify_url" not in r
    first = relay["sent"][0]
    assert first["to"] == NEW["email"] and NEW["full_name"] not in first["body"]
    token = re.search(r"token=([\w-]+)", first["body"])[1]
    assert demo.post("/api/auth/verify", params={"token": token}).status_code == 200
    with SessionLocal() as db:
        db.scalar(select(User).where(User.email == NEW["email"])).mail_sent_at = None
        db.commit()
    demo.post("/api/auth/forgot-password", json={"email": NEW["email"]})
    token = re.search(r"sifre-yenile\?token=([\w-]+)", relay["sent"][1]["body"])[1]
    assert demo.post("/api/auth/reset-password", json={"token": token, "password": "yeni-sifre1"}).status_code == 200
    assert demo.get("/api/auth/demo").json()["mail"] is True
    assert "gereksiz" in r["message"]
    assert "gereksiz" in demo.post("/api/auth/forgot-password", json={"email": "202300000000@ogr.balikesir.edu.tr"}).json()["message"]


@pytest.mark.parametrize("reply", [httpx.Response(200, json={"ok": False}), httpx.Response(200, text="<html>hata</html>"),
                                   httpx.Response(500), httpx.ConnectError("https://script.google.com/gizli")])
def test_aktarici_hatasinda_baglanti_ekranda_ve_adres_gunlukte_yok(demo, relay, reply, caplog):
    relay["reply"] = reply
    r = demo.post("/api/auth/register", json=NEW).json()
    assert not r["sent"] and "token=" in r["verify_url"]
    assert "gizli" not in caplog.text


def test_aktarici_yalnizca_numarali_okul_adresine(demo, relay):
    with SessionLocal() as db:
        emails = list(db.scalars(select(User.email)))
    for email in [*emails, get_settings().staj_burosu_email, "mfstaj@balikesir.edu.tr", "biri@gmail.com"]:
        assert not mail.demo_can_mail(email)
        demo.post("/api/auth/forgot-password", json={"email": email})
        with pytest.raises(OSError):
            mail.send_account_mail(email, "k", "m")
    hoca = as_role(demo, "commission")
    waiting = next(a for a in demo.get("/api/review/applications", headers=hoca).json() if a["status"] == "hoca_incelemesinde")
    demo.post(f"/api/review/applications/{waiting['id']}/approve", headers=hoca, files={"file": PDF})
    assert demo.post("/api/review/dispatch", headers=hoca, json={"application_ids": [waiting["id"]]}).status_code == 201
    assert relay["sent"] == []


def test_aktarici_sinirlari(demo, relay, monkeypatch):
    # Başarısız gönderimler haktan düşmez
    relay["reply"], ok = httpx.Response(200, json={"ok": False}), relay["reply"]
    for _ in range(mail.PER_ADDRESS_DAILY + 1):
        assert not demo.post("/api/auth/register", json=NEW).json()["sent"]
    assert len(relay["sent"]) == mail.PER_ADDRESS_DAILY + 1
    relay["reply"] = ok
    relay["sent"].clear()
    again = lambda i: {**NEW, "password": f"sifre1234{i}"}  # noqa: E731  (farklı şifre: yeni kayıt sayılır)
    for i in range(mail.PER_ADDRESS_DAILY):
        assert demo.post("/api/auth/register", json=again(i)).json()["sent"]
    assert not demo.post("/api/auth/register", json=again(9)).json()["sent"]
    monkeypatch.setattr(get_settings(), "mail_relay_daily_limit", mail.PER_ADDRESS_DAILY + 1)
    results = [demo.post("/api/auth/register", json={**NEW, "email": f"20231370908{i}@ogr.balikesir.edu.tr"}).json()["sent"]
               for i in range(2)]
    assert results == [True, False] and len(relay["sent"]) == mail.PER_ADDRESS_DAILY + 1


def test_ayni_anda_kayitta_tek_hesap_tek_eposta(demo, relay, monkeypatch):
    post = mail.httpx.post

    def slow(*a, **k):
        time.sleep(0.3)
        return post(*a, **k)
    monkeypatch.setattr(mail.httpx, "post", slow)
    with ThreadPoolExecutor(4) as pool:
        results = list(pool.map(lambda _: demo.post("/api/auth/register", json=NEW), range(4)))
    assert [r.status_code for r in results] == [201] * 4 and all(r.json()["sent"] for r in results)
    assert len(relay["sent"]) == 1
    token = re.search(r"token=([\w-]+)", relay["sent"][0]["body"])[1]
    assert demo.post("/api/auth/verify", params={"token": token}).status_code == 200


def test_aktarici_nedeni_gunlukte_kisisel_bilgi_yok(demo, relay, caplog):
    relay["reply"] = httpx.Response(200, json={"ok": False, "neden": "google_hatasi",
                                               "ayrinti": f"Limit exceeded {NEW['email']} https://a.b/c?token=gizli"})
    demo.post("/api/auth/register", json=NEW)
    assert "google_hatasi Limit exceeded ***" in caplog.text
    assert NEW["email"] not in caplog.text and "gizli" not in caplog.text


def test_veritabani_hatasi_ve_erisim_gunlugu_bilgi_sizdirmaz(client):
    with SessionLocal() as db:
        db.add_all([User(email="ayni@example.com", password_hash="gizli-ozet", full_name="Gizli Ad", role="student")
                    for _ in range(2)])
        with pytest.raises(IntegrityError) as e:
            db.commit()
    assert "gizli" not in str(e.value).lower() and "ayni@" not in str(e.value)
    record = logging.LogRecord("uvicorn.access", logging.INFO, "", 0, '%s - "%s %s HTTP/%s" %d',
                               ("1.2.3.4", "POST", "/api/auth/verify?token=gizli-kod", "1.1", 200), None)
    assert logging.getLogger("uvicorn.access").filter(record)
    assert "token=***" in record.getMessage() and "gizli" not in record.getMessage()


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
