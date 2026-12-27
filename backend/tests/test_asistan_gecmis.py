"""Öğrencinin asistan konuşması: sunucuda kalır, yalnızca kendisi görür, "Geçmişi sil" ile kendisi siler."""
from datetime import datetime, timedelta, timezone

from app.db import SessionLocal
from app.models import ConversationTurn
from conftest import login


def ask(client, h, message):
    return client.post("/api/chat", json={"message": message}, headers=h).json()


def test_konusma_saklanir_ve_yalnizca_ogrenciye_ait(client):
    ali = login(client, "ali@ogr.balikesir.edu.tr")
    veli = login(client, "veli@ogr.balikesir.edu.tr")
    ask(client, ali, "Staj defteri ne zaman teslim edilir?")
    ask(client, ali, "Cumartesi sayılır mı?")
    hist = client.get("/api/chat/history", headers=ali).json()
    assert [q["question"] for q in hist] == ["Staj defteri ne zaman teslim edilir?", "Cumartesi sayılır mı?"]
    assert client.get("/api/chat/history", headers=veli).json() == []
    hoca = login(client, "hoca@balikesir.edu.tr")
    assert client.get("/api/chat/history", headers=hoca).status_code == 403


def test_hocanin_cevabi_konusmada_sorunun_altinda(client):
    ali = login(client, "ali@ogr.balikesir.edu.tr")
    hoca = login(client, "hoca@balikesir.edu.tr")
    qid = ask(client, ali, "Staj defteri ne zaman teslim edilir?")["question_id"]
    client.post(f"/api/review/questions/{qid}", headers=hoca, json={"action": "duzelt", "answer": "2 ay içinde."})
    q = client.get("/api/chat/history", headers=ali).json()[0]
    assert q["teacher_answer"] == "2 ay içinde." and q["status"] == "duzeltildi"


def test_yeni_sohbet_konusmayi_siler_inceleme_kaydi_kalir(client):
    ali = login(client, "ali@ogr.balikesir.edu.tr")
    hoca = login(client, "hoca@balikesir.edu.tr")
    ask(client, ali, "Staj defteri ne zaman teslim edilir?")
    assert client.delete("/api/chat/history", headers=ali).status_code == 204
    assert client.get("/api/chat/history", headers=ali).json() == []
    with SessionLocal() as db:
        assert db.query(ConversationTurn).count() == 0
    assert len(client.get("/api/review/questions", headers=hoca).json()) == 1


def test_gecmis_kendiliginden_silinmez_ve_sayfalanir(client):
    ali = login(client, "ali@ogr.balikesir.edu.tr")
    for i in range(5):
        ask(client, ali, f"Soru {i}")
    with SessionLocal() as db:
        for t in db.query(ConversationTurn):
            t.created_at = datetime.now(timezone.utc) - timedelta(days=400)
        db.commit()
    last = client.get("/api/chat/history", params={"limit": 2}, headers=ali).json()
    assert [q["question"] for q in last] == ["Soru 3", "Soru 4"]
    older = client.get("/api/chat/history", params={"limit": 2, "before": last[0]["id"]}, headers=ali).json()
    assert [q["question"] for q in older] == ["Soru 1", "Soru 2"]


def test_hazir_cumleler_yalnizca_ilgili_soruda():
    from app.services.student_context import focus_summary
    s = ("Gün özeti: ...\nHAZIR CÜMLE (gün sorularında aynen kullan): 20 gününü tamamladın."
         "\nHAZIR DURUM LİSTESİ (...):\n- 1. staj (X): Staj.")
    tarih = focus_summary(s, "Peki benim için bu tarih ne oluyor?")
    assert "HAZIR" not in tarih and "Gün özeti" in tarih
    assert "HAZIR CÜMLE" in focus_summary(s, "kac gun eksigim var")
    assert "HAZIR DURUM" not in focus_summary(s, "kac gun eksigim var")
    durum = focus_summary(s, "başvurum ne durumda")
    assert "HAZIR DURUM" in durum and "1. staj (X)" in durum and "HAZIR CÜMLE" not in durum
