"""Öğrenci tarafı sadeleşmesi: hazır durum listesi, iletme metni, cevabın bildirimde gelmesi."""
from types import SimpleNamespace

import pytest

from app.config import get_settings
from app.services import rag
from app.services.questions import FORWARDED_NOTE
from conftest import login


@pytest.fixture()
def model(monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "ai_provider", "openai")
    monkeypatch.setattr(s, "openai_api_key", "test")
    monkeypatch.setattr(s, "rag_embedding_model", "")
    state = {"reply": "DURUM: BILINMIYOR\n\nSoru stajla ilgili ama cevabı kaynaklarda yok.", "calls": []}

    class FakeLLM:
        def __init__(self, **kw):
            pass

        def invoke(self, messages):
            state["calls"].append(messages)
            return SimpleNamespace(content=state["reply"])

    import langchain_openai
    monkeypatch.setattr(langchain_openai, "ChatOpenAI", FakeLLM)
    rag.reset_kb()
    yield state
    rag.reset_kb()


def test_iletilen_soruda_ogrenci_yalnizca_sabit_metni_gorur(client, model):
    h = login(client, "ali@ogr.balikesir.edu.tr")
    r = client.post("/api/chat", json={"message": "Staj yerim kapanırsa ne olur?"}, headers=h).json()
    assert r["answer"] == FORWARDED_NOTE and "yetkili" in r["answer"] and "bildirim" in r["answer"]


def test_hocanin_cevabi_bildirimin_icinde(client, model):
    hoca = login(client, "hoca@balikesir.edu.tr")
    h = login(client, "ali@ogr.balikesir.edu.tr")
    qid = client.post("/api/chat", json={"message": "Staj yerim kapanırsa ne olur?"}, headers=h).json()["question_id"]
    client.post(f"/api/review/questions/{qid}", headers=hoca, json={"action": "cevapla", "answer": "Komisyona dilekçe ver."})
    n = client.get("/api/notifications", headers=h).json()[0]
    assert "Cevap: Komisyona dilekçe ver." in n["message"] and n["link"] == f"/asistan?soru={qid}"


def test_basvuru_durumu_hazir_listede(client, model):
    h = login(client, "ali@ogr.balikesir.edu.tr")
    model["reply"] = "DURUM: CEVAP\n\nBaşvurun yok."
    client.post("/api/chat", json={"message": "Başvurum ne durumda, sıradaki adımım ne?"}, headers=h)
    prompt = model["calls"][-1][-1].content
    assert "HAZIR DURUM LİSTESİ" in prompt and "Yeni başvuru" in prompt


def test_durum_satiri_isyeri_ve_siradaki_adim():
    from datetime import date
    from app.models import Status as S
    from app.services.student_context import status_line
    app = SimpleNamespace(company_name="Örnek Yazılım", start_date=date(2026, 7, 1), end_date=date(2026, 7, 29),
                          internship_no=1, status=S.DUZELTME_ISTENDI)
    line = status_line(app)
    assert "1. staj (Örnek Yazılım, 01.07.2026 - 29.07.2026): Düzeltme istendi." in line and "Sıradaki adım" in line
    app.status = S.STAJ_ONAYLANDI
    assert status_line(app).endswith("tamamlandı.")
