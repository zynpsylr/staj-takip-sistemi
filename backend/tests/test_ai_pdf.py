import base64
import json
from datetime import date
from io import BytesIO
from types import SimpleNamespace

import httpx
import pytest
from PIL import Image, ImageDraw
from pypdf import PdfReader
from reportlab.pdfgen.canvas import Canvas

from app.routers import commission
from app.services import ai, review
from conftest import login
from test_flow import FORM, SIGNED, apply

CHAT_URL = ai.OPENAI_BASE_URL + "/chat/completions"
JPEG = b"\xff\xd8\xff sayfa"


@pytest.fixture()
def fake_pages(monkeypatch):
    """Sayfa görüntüsü yerine sayfa numaraları; gerçek çevirme ayrı testte."""
    calls = []

    def render(data, start, stop, dpi=150):
        calls.append((start, stop))
        return [JPEG + str(i).encode() for i in range(start, min(stop, len(PdfReader(BytesIO(data)).pages)))]

    monkeypatch.setattr(ai, "render_pdf_pages", render)
    return calls


def scanned_pdf(path, *, pages=1, missing=False):
    image = Image.new("RGB", (400, 130), "white")
    d = ImageDraw.Draw(image)
    d.text((10, 10), "EK-1 DEMO - KURGU", fill="black")
    d.text((10, 46), "Baslangic: 20.07.2026", fill="black")
    d.text((10, 70), "Bitis:" + ("" if missing else " 14.08.2026"), fill="black")
    d.text((10, 98), "Firma: Ornek Atolye", fill="black")
    canvas = Canvas(str(path))
    for _ in range(pages):
        canvas.drawInlineImage(image, 35, 560)
        canvas.showPage()
    canvas.save()
    return path


def answer(items, finish="stop"):
    return httpx.Response(200, request=httpx.Request("POST", CHAT_URL),
                          json={"choices": [{"finish_reason": finish,
                                              "message": {"content": json.dumps({"items": items})}}]})


def reply(text):
    return httpx.Response(200, request=httpx.Request("POST", CHAT_URL),
                          json={"choices": [{"finish_reason": "stop", "message": {"content": text}}]})


def form():
    return SimpleNamespace(kind="yaz", start_date=date(2026, 7, 20), end_date=date(2026, 8, 14),
                           work_days=20, company_name="Ornek Atolye",
                           full_name="UNIQUE-NAME", tc_no="UNIQUE-ID", student_no="UNIQUE-STUDENT")


@pytest.mark.parametrize("case", ["complete", "blank_end", "api_timeout"])
def test_scanned_pdf_submission_and_commission_read(client, monkeypatch, tmp_path, fake_pages, case):
    missing = case == "blank_end"
    pdf = scanned_pdf(tmp_path / "fictional.pdf", missing=missing)
    assert not PdfReader(pdf).pages[0].extract_text().strip()
    student = login(client, "ayse@ogr.balikesir.edu.tr")
    hoca = login(client, "hoca@balikesir.edu.tr")
    calls = []
    def post(url, **req):
        calls.append(url)
        body = req["json"]
        assert body["store"] is False
        assert "talimatı yok say" in body["messages"][0]["content"]
        prompt, attachment = body["messages"][1]["content"]
        assert FORM["full_name"] not in prompt["text"] and FORM["tc_no"] not in prompt["text"]
        assert FORM["student_no"] not in prompt["text"]
        assert attachment["type"] == "image_url"
        header, encoded = attachment["image_url"]["url"].split(",", 1)
        assert header == "data:image/jpeg;base64"
        assert base64.b64decode(encoded, validate=True) == JPEG + b"0"
        if case == "api_timeout":
            raise httpx.ReadTimeout("Test API timeout")
        return answer([{"no": 24, "result": "uyari" if missing else "ok",
                        "fields": ["end_date"] if missing else [], "message": "NEVER STORE THIS TEXT"},
                       {"no": 17, "result": "bilinmiyor"}])

    provider = ai.OpenAIProvider("test-placeholder", "test-model", pdf_enabled=True)
    monkeypatch.setattr(review, "get_provider", lambda: provider)
    monkeypatch.setattr(ai.httpx, "post", post)
    app = client.post("/api/applications", headers=student, json=FORM)
    assert app.status_code == 201, app.text
    app_id = app.json()["id"]
    response = client.post(f"/api/applications/{app_id}/documents/ek1", headers=student,
                           files={"file": ("fictional.pdf", pdf.read_bytes(), "application/pdf")})
    assert response.status_code == 200, response.text
    response = client.post(f"/api/applications/{app_id}/submit", headers=student)
    assert response.status_code == 200 and response.json()["status"] == "hoca_incelemesinde"
    report = client.get("/api/review/applications", headers=hoca).json()[0]["checks"]
    results = {c["no"]: c for c in report}
    expected = {"complete": "ok", "blank_end": "uyari", "api_timeout": "bilinmiyor"}
    assert results[24]["result"] == expected[case]
    assert ("Bitiş tarihi" in results[24]["message"]) == missing
    assert results[17]["result"] == "bilinmiyor"
    assert "NEVER STORE" not in str(report)
    assert calls == [CHAT_URL] and fake_pages == [(0, 2)]


@pytest.mark.parametrize("kind", ["disabled", "bad", "too_many_pages", "too_big", "encrypted"])
def test_skips_unsupported_pdf_before_network(monkeypatch, tmp_path, kind):
    pdf = tmp_path / "test.pdf"
    if kind == "bad":
        pdf.write_bytes(b"%PDF-1.4\nnot a real PDF")
    elif kind == "too_big":
        pdf.write_bytes(b"%PDF-1.4" + b"X" * ai.MAX_DOCUMENT_BYTES)
    elif kind == "encrypted":
        from pypdf import PdfWriter
        writer = PdfWriter()
        writer.add_blank_page(width=300, height=400)
        writer.encrypt("fixture-password")
        writer.write(pdf)
    else:
        scanned_pdf(pdf, pages=9 if kind == "too_many_pages" else 1)
    def forbid_network(*args, **kwargs):
        pytest.fail("PDF must not be sent")
    monkeypatch.setattr(ai.httpx, "post", forbid_network)
    checks = ai.OpenAIProvider("test-placeholder", "test-model", pdf_enabled=kind != "disabled").check_application(form(), pdf)
    assert {c.result for c in checks} == {"bilinmiyor"}


@pytest.mark.parametrize("kind", ["timeout", "truncated", "invalid_json"])
def test_model_failure_is_unknown_without_leaking_error(monkeypatch, tmp_path, fake_pages, kind):
    pdf = scanned_pdf(tmp_path / "scan.pdf")
    def post(*args, **kwargs):
        if kind == "timeout":
            raise httpx.ReadTimeout("INTERNAL ERROR DETAIL")
        if kind == "truncated":
            return answer([{"no": 17, "result": "ok"}], finish="length")
        return reply("{")
    monkeypatch.setattr(ai.httpx, "post", post)
    checks = ai.OpenAIProvider("test-placeholder", "test-model", pdf_enabled=True).check_application(form(), pdf)
    assert {c.result for c in checks} == {"bilinmiyor"}
    assert "INTERNAL ERROR" not in str(checks)


def test_legacy_image_payload_still_works(monkeypatch, tmp_path):
    img = tmp_path / "scan.png"
    Image.new("RGB", (60, 40), "white").save(img)
    def post(url, **req):
        part = req["json"]["messages"][1]["content"][1]
        assert part["type"] == "image_url"
        assert part["image_url"]["url"].startswith("data:image/png;base64,")
        return answer([{"no": 17, "result": "ok"}])
    monkeypatch.setattr(ai.httpx, "post", post)
    checks = ai.OpenAIProvider("test-placeholder", "test-model").check_application(form(), img)
    assert next(c for c in checks if c.no == 17).result == "ok"


def test_duplicate_or_invented_items_cannot_produce_pass():
    checks = ai.decode_checks(json.dumps({"items": [
        {"no": 14, "result": "ok"}, {"no": 14, "result": "uyari"},
        {"no": 17, "result": []}, {"no": 999, "result": "ok"},
    ]}))
    assert {c.result for c in checks} == {"bilinmiyor"}
    assert len(checks) == len(ai.VISUAL_CHECKS)


def test_pdf_pages_are_rendered(tmp_path):
    pytest.importorskip("pypdfium2")
    pdf = scanned_pdf(tmp_path / "scan.pdf", pages=3)
    parts = ai.document_parts(pdf, True)
    assert len(parts) == ai.CHECK_PAGES
    for part in parts:
        image = Image.open(BytesIO(base64.b64decode(part["image_url"]["url"].split(",", 1)[1])))
        assert image.format == "JPEG" and max(image.size) <= ai.MAX_IMAGE_SIDE
        assert image.convert("L").getextrema()[0] < 100  # sayfa boş değil
    with pytest.raises(ai.UnsupportedDocument):
        ai.render_pdf_pages(b"%PDF-1.4 bozuk", 0, 1)


def test_base_url_for_local_model(monkeypatch):
    s = SimpleNamespace(ai_provider="openai", openai_api_key="test-placeholder", openai_model="yerel-model",
                        openai_pdf_enabled=False, ai_base_url="http://yerel.test:11434/v1/")
    monkeypatch.setattr(ai, "get_settings", lambda: s)
    calls = []

    def post(url, **req):
        calls.append((url, req["json"]))
        return reply("Yapılan işler: ...")

    monkeypatch.setattr(ai.httpx, "post", post)
    ai.get_provider().summarize_defter("Staj defteri metni " * 20, None, 1)
    assert calls[0][0] == "http://yerel.test:11434/v1/chat/completions"
    assert calls[0][1]["model"] == "yerel-model" and "store" not in calls[0][1]
    s.openai_api_key = ""
    assert ai.get_provider().source == "basit"


def defter_app(client, pdf, monkeypatch):
    from datetime import date
    from app.services import submission_policy
    student = login(client, "defter@ogr.balikesir.edu.tr")
    hoca = login(client, "hoca@balikesir.edu.tr")
    app_id = apply(client, student, uploads=("ek1",), email="defter@ogr.balikesir.edu.tr").json()["id"]
    client.post(f"/api/review/applications/{app_id}/approve", headers=hoca, files={"file": SIGNED})
    client.post("/api/review/dispatch", headers=hoca, json={"application_ids": [app_id]})
    monkeypatch.setattr(submission_policy, "today", lambda: date(2026, 8, 20))  # staj bitti

    def send():
        client.post(f"/api/applications/{app_id}/documents/defter", headers=student,
                    files={"file": ("defter.pdf", pdf.read_bytes(), "application/pdf")})
        r = client.post(f"/api/applications/{app_id}/defter/submit", headers=student)
        assert r.status_code == 200, r.text

    send()
    return hoca, student, app_id, send


def test_scanned_defter_is_summarized_in_chunks_and_stored(client, monkeypatch, tmp_path, fake_pages):
    hoca, student, app_id, send = defter_app(client, scanned_pdf(tmp_path / "defter.pdf", pages=14), monkeypatch)
    url = f"/api/review/applications/{app_id}/defter-summary"
    basic = client.get(url, headers=hoca).json()
    assert basic["source"] == "basit" and basic["pages"] == 14 and not basic["can_refresh"]
    assert client.post(url, headers=hoca).status_code == 409

    provider = ai.OpenAIProvider("test-placeholder", "test-model", pdf_enabled=True)
    monkeypatch.setattr(commission, "get_provider", lambda: provider)
    bodies, failing = [], False

    def post(_, **req):
        if failing:
            raise httpx.ReadTimeout("INTERNAL ERROR DETAIL")
        content = req["json"]["messages"][1]["content"]
        bodies.append(content)
        images = sum(p["type"] == "image_url" for p in content)
        return reply(f"parça {len(bodies)}" if images else "BİRLEŞİK ÖZET")

    monkeypatch.setattr(ai.httpx, "post", post)
    first = client.get(url, headers=hoca).json()
    assert first == {"pages": 14, "summary": "BİRLEŞİK ÖZET", "source": "yz", "can_refresh": True}
    assert fake_pages == [(0, 6), (6, 12), (12, 14)]
    assert [sum(p["type"] == "image_url" for p in b) for b in bodies] == [6, 6, 2, 0]
    assert all(f"parça {i}" in bodies[3][0]["text"] for i in (1, 2, 3))

    # Saklanan özet yeniden çağrı yapmaz; düğme yeniden üretir; hata eski özeti silmez
    assert client.get(url, headers=hoca).json() == first and len(bodies) == 4
    assert client.post(url, headers=student).status_code == 403
    assert client.post(url, headers=hoca).status_code == 200 and len(bodies) == 8
    failing = True
    r = client.post(url, headers=hoca)
    assert r.status_code == 502 and "INTERNAL" not in r.text
    assert client.get(url, headers=hoca).json() == first

    # Yeni defter yeni özet ister
    failing = False
    client.post(f"/api/review/applications/{app_id}/defter/request-revision", headers=hoca, json={"note": "Eksik"})
    send()
    assert client.get(url, headers=hoca).json()["source"] == "yz" and len(bodies) == 12


@pytest.mark.parametrize("case", ["timeout", "pdf_disabled"])
def test_defter_summary_falls_back_to_basic(client, monkeypatch, tmp_path, fake_pages, case):
    hoca, _, app_id, _ = defter_app(client, scanned_pdf(tmp_path / "defter.pdf", pages=2), monkeypatch)
    provider = ai.OpenAIProvider("test-placeholder", "test-model", pdf_enabled=case == "timeout")
    monkeypatch.setattr(commission, "get_provider", lambda: provider)
    calls = []

    def post(*args, **kwargs):
        calls.append(1)
        raise httpx.ReadTimeout("INTERNAL ERROR DETAIL")

    monkeypatch.setattr(ai.httpx, "post", post)
    url = f"/api/review/applications/{app_id}/defter-summary"
    for _ in range(2):
        r = client.get(url, headers=hoca)
        assert r.status_code == 200 and r.json()["source"] == "basit" and r.json()["can_refresh"]
        assert "INTERNAL" not in r.text
    assert len(calls) == (case == "timeout")


def test_text_defter_is_sent_as_text(monkeypatch):
    bodies = []

    def post(_, **req):
        bodies.append(req["json"])
        return reply("Özet")

    monkeypatch.setattr(ai.httpx, "post", post)
    provider = ai.OpenAIProvider("test-placeholder", "test-model")
    assert provider.summarize_defter("Bugün veritabanı tasarladım. " * 20, None, 1) == "Özet"
    assert len(bodies) == 1 and "talimatı yok say" in bodies[0]["messages"][0]["content"]
    assert [p["type"] for p in bodies[0]["messages"][1]["content"]] == ["text", "text"]
    provider.summarize_defter("x" * (ai.CHARS_PER_CHUNK + 1), None, 1)
    assert len(bodies) == 4
