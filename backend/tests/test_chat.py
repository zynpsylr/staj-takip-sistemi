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
    assert {"staj_yonergesi.pdf", "staj_el_kitabi.pdf", "akademik_takvim_2025-2026.pdf",
            "staj_sicil_fisi.docx", "EK-3_isssizlik_fonu_listesi.xlsx"} <= files
    assert all(len(c.text) <= rag.CHUNK_SIZE for c in kb.chunks)
    assert kb.vectors is None  # mock modda embedding yok


@pytest.mark.parametrize("soru, dosya", [
    ("Staj defteri ne zaman teslim edilir?", "staj_el_kitabi.pdf"),
    ("Sorumlu mühendis olmayan yerde staj yapabilir miyim?", "staj_el_kitabi.pdf"),
    ("Ücretli stajda işsizlik fonu formu", "EK-2_isssizlik_fonu_bilgi_formu.pdf"),
    ("Güz yarıyılı ne zaman başlıyor?", "akademik_takvim_2025-2026.pdf"),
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
    assert any("iki ay" in s["excerpt"] for s in body["sources"])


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


def test_takvim_sayfasinin_birimi_etikette():
    kb = rag.get_kb()
    tip = [c for c in kb.chunks if c.file.startswith("akademik") and c.page == 3]
    assert tip and all("Tıp" in rag.source_label(c) for c in tip)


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
