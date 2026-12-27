"""Staj asistanının hoca tarafı: soru kaydı, iletme, onay, SSS ve Excel."""
from io import BytesIO
from types import SimpleNamespace

import pytest
from openpyxl import Workbook

from app.config import get_settings
from app.services import rag
from conftest import login


@pytest.fixture(autouse=True)
def fresh_kb():
    rag.reset_kb()
    yield
    rag.reset_kb()


@pytest.fixture()
def model(monkeypatch):
    """Sahte model: cevap metni test içinden ayarlanır."""
    s = get_settings()
    monkeypatch.setattr(s, "ai_provider", "openai")
    monkeypatch.setattr(s, "openai_api_key", "test")
    monkeypatch.setattr(s, "rag_embedding_model", "")
    state = {"reply": "DURUM: CEVAP\n\nDefter iki ay içinde teslim edilir [1].", "calls": []}

    class FakeLLM:
        def __init__(self, **kw):
            pass

        def invoke(self, messages):
            state["calls"].append(messages)
            return SimpleNamespace(content=state["reply"])

    import langchain_openai
    monkeypatch.setattr(langchain_openai, "ChatOpenAI", FakeLLM)
    return state


def ask(client, h, message="Staj defteri ne zaman teslim edilir?"):
    r = client.post("/api/chat", json={"message": message}, headers=h)
    assert r.status_code == 200, r.text
    return r.json()


def notes(client, h):
    return client.get("/api/notifications", headers=h).json()


def test_durum_etiketi_ayrilir():
    assert rag.split_status("DURUM: CEVAP\n\nEvet [1].") == ("cevap", "Evet [1].")
    assert rag.split_status("**DURUM: BILINMIYOR**\nBilgi yok.") == ("bilinmiyor", "Bilgi yok.")
    assert rag.split_status("DURUM: KONU_DIŞI\n\nŞifre şöyle...") == ("konu_disi", rag.OFF_TOPIC_TEXT)
    assert rag.split_status("Etiketsiz cevap") == ("cevap", "Etiketsiz cevap")


def test_cevaplanan_soru_kaydedilir_etiket_gorunmez(client, model):
    h = login(client, "ali@ogr.balikesir.edu.tr")
    r = ask(client, h)
    assert r["question_status"] == "cevaplandi" and not r["answer"].startswith("DURUM")
    mine = client.get("/api/chat/questions", headers=h).json()
    assert [q["id"] for q in mine] == [r["question_id"]]


def test_cevaplanamayan_soru_hocaya_gider_ve_hoca_cevaplar(client, model):
    hoca = login(client, "hoca@balikesir.edu.tr")
    h = login(client, "ali@ogr.balikesir.edu.tr", name="Ali Öğrenci")
    model["reply"] = "DURUM: BILINMIYOR\n\nBu konuda kaynaklarda bilgi yok."
    r = ask(client, h, "Staj yerim kapanırsa ne olur?")
    assert r["question_status"] == "hocaya_iletildi" and "komisyonuna ilettim" in r["answer"]
    n = notes(client, hoca)
    assert n and n[0]["link"] == f"/sorular?soru={r['question_id']}"

    pending = client.get("/api/review/questions", params={"status": "hocaya_iletildi"}, headers=hoca).json()
    assert pending[0]["student_name"] == "Ali Öğrenci"
    out = client.post(f"/api/review/questions/{r['question_id']}", headers=hoca,
                      json={"action": "cevapla", "answer": "Komisyona dilekçe ver, yeni yer bulunur."}).json()
    assert out["status"] == "hoca_cevapladi" and out["faq_id"] is None
    n = notes(client, h)
    assert "cevaplandı" in n[0]["message"] and n[0]["link"] == f"/asistan?soru={r['question_id']}"
    assert client.get("/api/chat/questions", headers=h).json()[0]["teacher_answer"].startswith("Komisyona")


def test_hoca_dogrular_ve_duzeltir(client, model):
    hoca = login(client, "hoca@balikesir.edu.tr")
    h = login(client, "ali@ogr.balikesir.edu.tr")
    a, b = ask(client, h)["question_id"], ask(client, h)["question_id"]
    assert client.post(f"/api/review/questions/{a}", headers=hoca, json={"action": "dogrula"}).json()["status"] == "dogrulandi"
    assert client.post(f"/api/review/questions/{b}", headers=hoca, json={"action": "duzelt"}).status_code == 409  # cevap yok
    r = client.post(f"/api/review/questions/{b}", headers=hoca, json={"action": "duzelt", "answer": "İki ay değil 30 gün."})
    assert r.json()["status"] == "duzeltildi"
    msgs = [n["message"] for n in notes(client, h)]
    assert any("doğrulandı" in m for m in msgs) and any("düzeltildi" in m for m in msgs)
    # aynı soru ikinci kez doğrulanamaz
    assert client.post(f"/api/review/questions/{a}", headers=hoca, json={"action": "dogrula"}).status_code == 409
    done = client.get("/api/review/questions", params={"status": ["dogrulandi", "duzeltildi"]}, headers=hoca).json()
    assert {q["id"] for q in done} == {a, b}
    assert client.get("/api/review/questions/counts", headers=hoca).json()["dogrulandi"] == 1


def test_konu_disi(client, model):
    hoca = login(client, "hoca@balikesir.edu.tr")
    h = login(client, "ali@ogr.balikesir.edu.tr")
    model["reply"] = "DURUM: KONU_DISI\n\nŞifreni şöyle sıfırlarsın"
    r = ask(client, h, "Okul e-posta şifremi unuttum")
    assert r["question_status"] == "konu_disi" and r["answer"] == rag.OFF_TOPIC_TEXT and r["sources"] == []
    assert notes(client, hoca) == []  # hocaya gitmez


def test_ogrenci_hocaya_sorabilir(client, model):
    hoca = login(client, "hoca@balikesir.edu.tr")
    h = login(client, "ali@ogr.balikesir.edu.tr")
    other = login(client, "veli@ogr.balikesir.edu.tr")
    qid = ask(client, h)["question_id"]
    assert client.post(f"/api/chat/questions/{qid}/forward", json={}, headers=other).status_code == 404
    r = client.post(f"/api/chat/questions/{qid}/forward", json={"note": "Benim durumum farklı"}, headers=h)
    assert r.json()["status"] == "hocaya_iletildi" and r.json()["student_note"] == "Benim durumum farklı"
    assert "yetersiz" in notes(client, hoca)[0]["message"]
    assert client.post(f"/api/chat/questions/{qid}/forward", json={}, headers=h).status_code == 409


def test_hocanin_sorusu_kaydedilmez(client, model):
    hoca = login(client, "hoca@balikesir.edu.tr")
    r = ask(client, hoca)
    assert r["question_id"] is None
    assert client.get("/api/review/questions", headers=hoca).json() == []


def test_ogrenci_komisyon_uclarina_erisemez(client):
    h = login(client, "ali@ogr.balikesir.edu.tr")
    assert client.get("/api/review/questions", headers=h).status_code == 403
    assert client.post("/api/review/faq", json={"question": "abc", "answer": "x"}, headers=h).status_code == 403


def test_sss_kaynak_olur_ve_ogrenci_sorusu_kendiliginden_paylasilmaz(client, model):
    hoca = login(client, "hoca@balikesir.edu.tr")
    h = login(client, "ali@ogr.balikesir.edu.tr")
    model["reply"] = "DURUM: BILINMIYOR\n\nBilgi yok."
    qid = ask(client, h, "Ben 12345 numaralı Ali, kuzenimin şirketinde staj yapabilir miyim?")["question_id"]
    client.post(f"/api/review/questions/{qid}", headers=hoca, json={"action": "cevapla", "answer": "Evet, uygunsa."})
    assert client.get("/api/review/faq", headers=hoca).json() == []  # paylaşım hocanın açık onayıyla

    # hoca kişisel bilgiyi çıkarıp paylaşır
    qid = ask(client, h, "Ben 12345 numaralı Ali, akrabamın şirketinde staj yapabilir miyim?")["question_id"]
    out = client.post(f"/api/review/questions/{qid}", headers=hoca, json={
        "action": "cevapla", "answer": "Evet, uygunsa.",
        "faq_question": "Akrabamın şirketinde staj yapabilir miyim?",
        "faq_answer": "Evet; şirket bölümün şartlarını sağlıyorsa yapılabilir."}).json()
    faq = client.get("/api/review/faq", headers=hoca).json()
    assert out["faq_id"] == faq[0]["id"] and "12345" not in faq[0]["question"]

    model["reply"] = "DURUM: CEVAP\n\nEvet [1]."
    r = ask(client, h, "Akrabamın şirketinde staj yapabilir miyim?")
    context = model["calls"][-1][-1].content
    assert "[1] Komisyonun önceki cevabı" in context and "12345" not in context
    assert r["sources"][0]["title"] == rag.FAQ_TITLE and r["sources"][0]["file"] == ""


def test_sss_duzenle_sil(client):
    hoca = login(client, "hoca@balikesir.edu.tr")
    fid = client.post("/api/review/faq", json={"question": "Soru bir", "answer": "Cevap"}, headers=hoca).json()["id"]
    assert client.put(f"/api/review/faq/{fid}", json={"question": "Soru iki", "answer": "Yeni"},
                      headers=hoca).json()["question"] == "Soru iki"
    assert client.delete(f"/api/review/faq/{fid}", headers=hoca).status_code == 204
    assert client.get("/api/review/faq", headers=hoca).json() == []


def xlsx(rows):
    wb = Workbook()
    for r in rows:
        wb.active.append(r)
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_excel_ile_sss(client):
    hoca = login(client, "hoca@balikesir.edu.tr")
    data = xlsx([["Tarih", "Soru", "Cevap"], ["1.1.2026", "Staj notu kim girer?", "Danışman OBS'den girer."],
                 [None, "Boş cevap", None], ["2.1.2026", "Staj notu kim girer?", "Tekrar"]])
    r = client.post("/api/review/faq/import", headers=hoca,
                    files={"file": ("sorular.xlsx", data, "application/octet-stream")}).json()
    assert r == {"added": 1, "skipped": 1}
    assert client.get("/api/review/faq", headers=hoca).json()[0]["question"] == "Staj notu kim girer?"
    # başlıksız: ilk iki sütun
    from app.services.questions import parse_faq_excel
    assert parse_faq_excel(xlsx([["S1", "C1"], ["S2", "C2"]])) == [("S1", "C1"), ("S2", "C2")]
    bad = client.post("/api/review/faq/import", headers=hoca, files={"file": ("x.xlsx", b"bozuk", "x")})
    assert bad.status_code == 400


def test_sss_eslesme_vektor_ve_anahtar_kelime():
    faqs = [rag.Faq(1, "Staj notunu kim girer?", "Danışman", [1.0, 0.0]),
            rag.Faq(2, "Yemekhane nerede?", "Bilmiyorum", [0.0, 1.0])]
    assert [c.id for c in rag.faq_matches(faqs, "x", [0.9, 0.1])] == [-1]
    assert [c.id for c in rag.faq_matches(faqs, "staj notunu kim girer", None)] == [-1]
    assert rag.faq_matches(faqs, "tamamen alakasız bir cümle", None) == []


def test_gun_cumlesi_kodda_kurulur():
    from app.services.student_context import days_sentence
    assert days_sentence(40, 20, 20) == ("Toplam 40 iş günü staj gerekiyor; 20 gününü tamamladın, 20 gün eksiğin var. "
                                        "Devam eden 20 günlük stajın kabul edilince eksiğin kalmayacak.")
    assert days_sentence(40, 40, 0) == "Toplam 40 iş günü staj gerekiyor ve hepsini tamamladın, eksik günün yok."


def test_gecmis_takvim_notu():
    from datetime import date
    items = [rag.CalendarItem("sinav", date(2027, 6, 28), date(2027, 7, 2), "Bahar bütünleme")]
    cal = rag.Chunk(1, "", rag.CALENDAR_TITLE, None, "x")
    doc = rag.Chunk(2, "staj_yonergesi.pdf", "Yönerge", 1, "x")
    assert "henüz sisteme" in rag.calendar_note(items, [cal], date(2027, 9, 1))
    assert rag.calendar_note(items, [cal], date(2026, 12, 27)) == ""
    assert rag.calendar_note(items, [doc], date(2027, 9, 1)) == ""
    assert rag.calendar_note([], [cal], date(2027, 9, 1)) == ""
