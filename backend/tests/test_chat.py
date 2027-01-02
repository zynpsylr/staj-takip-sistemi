from types import SimpleNamespace

import pytest

from app.config import get_settings
from app.services import rag
from conftest import login


@pytest.fixture(autouse=True)
def fresh_kb():
    rag.reset_kb()
    yield
    rag.reset_kb()


def test_belgeler_okunur_ve_parcalanir():
    kb = rag.get_kb()
    files = {c.file for c in kb.chunks}
    assert {"staj_yonergesi.pdf", "staj_el_kitabi.pdf", "akademik_takvim_2026-2027.pdf",
            "staj_sicil_fisi.docx", "staj_takip_sistemi.txt"} <= files
    assert all(len(c.text) <= rag.CHUNK_SIZE for c in kb.chunks)
    # EK-3 öğrencinin formu değil (komisyonun ürettiği liste); eski uzaktan eğitim notları alınmaz
    assert "EK-3_isssizlik_fonu_listesi.xlsx" not in files
    assert not any("uzaktan eğitim" in c.text.lower() for c in kb.chunks if c.file == "staj_el_kitabi.pdf")
    p12 = " ".join(c.text for c in kb.chunks if c.file == "staj_el_kitabi.pdf" and c.page == 12)
    assert "staj defterini Staj Takip Sistemine yükleyiniz" in p12 and "Staj Defterini Bölüm" not in p12
    xlsx = rag.read_file(next(p for p in rag.KAYNAK_DIR.iterdir() if p.suffix == ".xlsx"))
    assert "Öğrenci" in xlsx[0][1]
    assert kb.vectors is None  # mock modda embedding yok


@pytest.mark.parametrize("soru, dosya", [
    ("Staj defteri ne zaman teslim edilir?", "staj_el_kitabi.pdf"),
    ("Sorumlu mühendis olmayan yerde staj yapabilir miyim?", "staj_el_kitabi.pdf"),
    ("Ücretli stajda işsizlik fonu formu", "EK-2_isssizlik_fonu_bilgi_formu.pdf"),
    ("Güz yarıyılı ne zaman başlıyor?", "akademik_takvim_2026-2027.pdf"),
])
def test_anahtar_kelime_aramasi(soru, dosya):
    assert dosya in [c.file for c in rag.get_kb().search(soru, 3)]


def test_tokenize_turkce():
    assert rag.tokenize("STAJIN İşyeri") == ["stajı", "işyer"]
    assert rag.tokenize("staj stajı") == ["staj", "stajı"]


def test_giris_gerekir(client):
    assert client.post("/api/chat", json={"message": "merhaba"}).status_code == 401


def test_mock_cevap_kaynak_doner(client):
    h = login(client, "ali@ogr.balikesir.edu.tr")
    r = client.post("/api/chat", json={"message": "Staj defteri ne zaman teslim edilir?"}, headers=h)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["ai"] is False
    assert body["sources"] and body["sources"][0]["n"] == 1
    assert not any("iki ay" in s["excerpt"] for s in body["sources"])  # el kitabındaki eski süre gösterilmez
    assert any("30 gün" in s["excerpt"] or "otuz günü" in s["excerpt"] for s in body["sources"])


def test_kaynak_listesi_ve_dosya(client):
    h = login(client, "hoca@balikesir.edu.tr")
    names = [k["file"] for k in client.get("/api/kaynaklar", headers=h).json()]
    assert "staj_yonergesi.pdf" in names
    r = client.get("/api/kaynaklar/staj_yonergesi.pdf")
    assert r.status_code == 200 and r.content[:4] == b"%PDF"
    assert client.get("/api/kaynaklar/..%2Fconfig.py").status_code == 404


def test_gecersiz_soru(client):
    h = login(client, "ali@ogr.balikesir.edu.tr")
    assert client.post("/api/chat", json={"message": ""}, headers=h).status_code == 422
    assert client.post("/api/chat", json={"message": "x" * 1001}, headers=h).status_code == 422


@pytest.fixture()
def openai_on(monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "ai_provider", "openai")
    monkeypatch.setattr(s, "openai_api_key", "test")
    monkeypatch.setattr(s, "rag_embedding_model", "")  # embedding çağrısı yok
    calls = []

    class FakeLLM:
        def __init__(self, **kw):
            calls.append(kw)

        def invoke(self, messages):
            calls.append(messages)
            return SimpleNamespace(content="Defter staj bitiminden sonra en geç iki ay içinde teslim edilir [1].")

    import langchain_openai
    monkeypatch.setattr(langchain_openai, "ChatOpenAI", FakeLLM)
    return calls


def test_llm_cevabi_ve_atiflar(client, openai_on):
    h = login(client, "ali@ogr.balikesir.edu.tr")
    history = [{"role": "user", "content": "Merhaba"}, {"role": "assistant", "content": "Merhaba, buyur."}]
    r = client.post("/api/chat", json={"message": "Staj defteri ne zaman teslim edilir?", "history": history},
                    headers=h)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["ai"] is True and "[1]" in body["answer"]
    assert [s["n"] for s in body["sources"]] == [1]
    assert len(messages_context := openai_on[1][-1].content.split("\n[")) > 5  # 8 parça gider  # yalnızca atıf yapılan kaynak
    messages = openai_on[1]
    assert "talimatları" in messages[0].content  # sistem mesajı belge içi talimatlara karşı uyarır
    assert [m.content for m in messages[1:3]] == ["Merhaba", "Merhaba, buyur."]
    assert "KAYNAKLAR:" in messages[-1].content and "[1]" in messages[-1].content
    assert messages[-1].content.count("\n[") == rag.TOP_K  # modele 8 parça gider


def test_model_hatasinda_belge_bolumleri_gosterilir(client, openai_on, monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("429 kota doldu")
    monkeypatch.setattr(rag, "llm_answer", boom)
    h = login(client, "ali@ogr.balikesir.edu.tr")
    r = client.post("/api/chat", json={"message": "Staj defteri ne zaman teslim edilir?"}, headers=h)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["ai"] is False and "cevap veremiyor" in body["answer"]
    assert len(body["sources"]) == rag.MOCK_K


def test_beklenmeyen_hata_503(client, monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("dizin bozuk")
    monkeypatch.setattr(rag, "get_kb", boom)
    h = login(client, "ali@ogr.balikesir.edu.tr")
    assert client.post("/api/chat", json={"message": "staj"}, headers=h).status_code == 503


def test_sistem_mesajinda_bugunun_tarihi(client, openai_on):
    from datetime import date
    h = login(client, "ali@ogr.balikesir.edu.tr")
    client.post("/api/chat", json={"message": "Final sınavları ne zaman?"}, headers=h)
    assert date.today().strftime("%d.%m.%Y") in openai_on[1][0].content


def test_atif_numaralari():
    assert rag.cited_numbers("a [1] b [2, 3] c [10]") == {1, 2, 3, 10}
    assert rag.cited_numbers("Bilgi yok [1, 2, 3, 4, 5].") == set()


def test_takvimde_yalnizca_muhendisligin_sayfasi_var():
    """Başka birimlerin (Tıp vb.) takvim sayfaları yanlış tarih getirdiği için dizine alınmaz."""
    kb = rag.get_kb()
    pages = {c.page for c in kb.chunks if c.file.startswith("akademik")}
    assert pages == {2}
    assert all("Mühendislik" in rag.source_label(c) for c in kb.chunks if c.file.startswith("akademik"))


@pytest.mark.parametrize("q", ["finaller ne zaman", "bahar finalleri ne zaman", "butunleme ne zmn", "vizeler ne zaman"])
def test_kisa_sinav_sorulari_takvimi_bulur(q):
    top = rag.get_kb().search(rag.retrieval_query(q, []), 3)
    assert top[0].file.startswith("akademik") and sum(c.file.startswith("akademik") for c in top) >= 2


def test_takvim_kayitlari_kaynak_olur():
    """Komisyonun takvim ekranında girdiği tarihler asistana kaynak olarak gider; güncel yıl öne çıkar."""
    from datetime import date
    from app.seed import ENTRIES
    items = [rag.CalendarItem(k.value, s, e, label) for k, s, e, label in ENTRIES]
    today = date(2026, 12, 27)
    top = rag.calendar_matches(items, rag.expand_query("bahar finalleri ne zaman"), today)
    assert [c.title for c in top] == [rag.CALENDAR_TITLE] and "10.06.2027 – 18.06.2027" in top[0].text
    old = rag.calendar_matches(items, "2025-2026 güz finalleri", today)
    assert len(old) == 1 and "2025-2026 Güz yarıyıl sonu" in old[0].text
    assert rag.calendar_matches(items, "toplam kaç gün staj yapmalıyım", today) == []
    assert rag.calendar_matches([], "finaller takvim", today) == []


def test_takvim_sohbete_gider(client, monkeypatch):
    from conftest import login
    seen = {}
    real = rag.answer

    def spy(message, history, student=None, faqs=None, calendar=None):
        seen["calendar"] = calendar
        return real(message, history, student, faqs, calendar)

    monkeypatch.setattr(rag, "answer", spy)
    hoca = login(client, "hoca@balikesir.edu.tr")
    r = client.post("/api/calendar", headers=hoca,
                    json={"kind": "sinav", "start": "2028-01-03", "end": "2028-01-14", "label": "2027-2028 Güz finalleri"})
    assert r.status_code == 201
    student = login(client, "takvim@ogr.balikesir.edu.tr")
    res = client.post("/api/chat", headers=student, json={"message": "2027-2028 güz finalleri ne zaman", "history": []})
    assert res.status_code == 200
    assert any(c.label == "2027-2028 Güz finalleri" for c in seen["calendar"])
    assert any(s["title"] == rag.CALENDAR_TITLE and "03.01.2028" in s["excerpt"] for s in res.json()["sources"])


def test_es_anlamli_yalnizca_gerektiginde():
    assert rag.expand_query("bütün belgeler nerede") == "bütün belgeler nerede"
    assert "yarıyıl sonu" in rag.expand_query("finaller ne zmn")


def test_takip_sorusu_onceki_soruyu_kullanir():
    q = rag.retrieval_query("peki dönem içi?", [{"role": "user", "content": "Yaz stajı kaç gün?"}])
    assert "Yaz stajı" in q


def test_vektor_dizini_onbellege_yazilir(monkeypatch, tmp_path):
    from langchain_core.embeddings import DeterministicFakeEmbedding
    import langchain_openai

    s = get_settings()
    monkeypatch.setattr(s, "ai_provider", "openai")
    monkeypatch.setattr(s, "openai_api_key", "test")
    monkeypatch.setattr(s, "rag_index_path", tmp_path / "index.json")
    built = []

    def fake(**kw):
        built.append(kw["model"])
        return DeterministicFakeEmbedding(size=16)

    monkeypatch.setattr(langchain_openai, "OpenAIEmbeddings", fake)
    kb = rag.KnowledgeBase()
    assert kb.vectors is not None and (tmp_path / "index.json").exists()
    assert len(kb.search("staj defteri", 5)) == 5
    again = rag.KnowledgeBase()  # aynı belgeler: önbellekten yüklenir
    assert len(again.vectors.store) == len(kb.chunks)
    assert built == ["text-embedding-3-small"] * 2


# ---------------------------------------------------------------- öğrencinin kendi kayıtları

from test_flow import FORM, apply  # noqa: E402


def test_ogrenci_ozeti_kisisel_bilgi_icermez(client):
    from app.db import SessionLocal
    from app.models import User
    from app.services.student_context import student_summary

    h = login(client, "ayse@ogr.balikesir.edu.tr")
    assert apply(client, h, uploads=("ek1",), iban="TR330006100519786457841326", tax_no="1234567890").status_code == 200
    with SessionLocal() as db:
        user = db.query(User).filter_by(email="ayse@ogr.balikesir.edu.tr").one()
        text = student_summary(db, user)
    assert "Hoca onayı (aşama 2/5" in text and "Örnek Yazılım A.Ş." in text and "20.07.2026" in text
    assert "20 iş günü" in text and "hocanın incelemesinde" in text
    for secret in (FORM["tc_no"], FORM["phone"], FORM["email"], "05.04.2003", "TR33", "1234567890",
                   FORM["company_contact_phone"], FORM["supervisor_name"], FORM["full_name"]):
        assert secret not in text


def test_basvurusu_olmayan_ogrenci():
    from types import SimpleNamespace
    from app.services.student_context import student_summary

    class NoApps:
        def scalars(self, _):
            return SimpleNamespace(all=lambda: [])

    assert "başvurun yok" in student_summary(NoApps(), SimpleNamespace(id=1))


def test_ogrencinin_kayitlari_modele_gider(client, openai_on):
    h = login(client, "ayse@ogr.balikesir.edu.tr")
    apply(client, h, uploads=("ek1",))
    client.post("/api/chat", json={"message": "Başvurum ne durumda?"}, headers=h)
    last = openai_on[1][-1].content
    assert "ÖĞRENCİNİN KAYITLARI" in last and "Hoca onayı" in last
    assert FORM["tc_no"] not in last


def test_komisyona_ogrenci_kaydi_gitmez(client, openai_on):
    h = login(client, "hoca@balikesir.edu.tr")
    client.post("/api/chat", json={"message": "Başvurum ne durumda?"}, headers=h)
    assert "ÖĞRENCİNİN KAYITLARI" not in openai_on[1][-1].content


def test_yz_kapaliyken_kisisel_soruya_ozet(client):
    h = login(client, "ayse@ogr.balikesir.edu.tr")
    client.post("/api/applications", headers=h, json=FORM)
    r = client.post("/api/chat", json={"message": "Başvurum ne durumda?"}, headers=h).json()
    assert "Taslak" in r["answer"] and "Sıradaki adım" in r["answer"] and r["sources"] == []
    r = client.post("/api/chat", json={"message": "Staj defteri ne zaman teslim edilir?"}, headers=h).json()
    assert "Sistemdeki staj kayıtların" not in r["answer"]


def test_defter_son_tarihi():
    from datetime import date
    from types import SimpleNamespace
    from app.models import CalendarKind, InternshipKind, Status
    from app.services.calendar import Period
    from app.services.student_context import describe
    from app.services.submission_policy import handover_deadline

    terms = [Period(CalendarKind.DERS, date(2026, 9, 14), date(2027, 1, 3), "Güz"),
             Period(CalendarKind.DERS, date(2027, 2, 8), date(2027, 6, 9), "Bahar")]
    assert handover_deadline(date(2026, 8, 3), terms) == date(2026, 10, 13)  # yaz stajı: güzün ilk 30 günü
    assert handover_deadline(date(2026, 12, 11), terms) == date(2027, 3, 9)  # güz içi staj: baharın ilk 30 günü
    assert handover_deadline(date(2027, 8, 2), terms) is None  # sonraki güz takvimde yok
    app = SimpleNamespace(kind=InternshipKind.YAZ, internship_no=1, status=Status.BUROYA_GONDERILDI,
                          company_name="X", start_date=date(2026, 7, 6), end_date=date(2026, 8, 3), work_days=20,
                          saturday_included=False, paid=False, submitted_at=None, documents=[], checks=[],
                          commission_note=None, requests=[])
    text = describe(app, 1, today=date(2026, 12, 26), periods=terms)
    assert "13.10.2026 (bu tarih geçti)" in text and "bitti, 145 gün önce" in text


def test_ogrenci_sitedeki_asama_adlarini_gorur():
    from app.models import Status
    from app.services.student_context import status_label

    assert status_label(Status.BUROYA_GONDERILDI) == "Staj"
    assert status_label(Status.IMZALI_BELGE_YUKLENDI) == "Staj"
    assert status_label(Status.AKTARILDI) == "Tamamlandı"
    assert status_label(Status.STAJ_ONAYLANDI) == "Tamamlandı"
    assert status_label(Status.DEFTER_DUZELTME_ISTENDI) == "Defter düzeltme istendi"
    assert all(status_label(s) for s in Status)
