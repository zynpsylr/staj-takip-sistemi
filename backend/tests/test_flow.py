from openpyxl import load_workbook

from app.services.excel import EK3_COLUMNS
from conftest import OUTBOX, login

FORM = {
    "full_name": "Ayşe Yılmaz", "tc_no": "10000000146", "student_no": "202113709001",
    "phone": "05321234567", "birth_date": "2003-04-05", "email": "ayse@ogr.balikesir.edu.tr",
    "internship_no": 1, "kind": "yaz", "start_date": "2026-07-20", "work_days": 20,
    "company_name": "Örnek Yazılım A.Ş.", "company_address": "Balıkesir", "company_staff_count": 40,
    "company_contact_phone": "02661234567", "company_field": "Yazılım geliştirme",
    "supervisor_name": "Ali Veli", "supervisor_title": "Bilgisayar Mühendisi",
}
PDF = ("ek1.pdf", b"%PDF-1.4 test", "application/pdf")


def apply(client, headers, uploads=("ek1", "ek2"), **overrides):
    """Taslak oluştur, imzalı belgeleri yükle, gönder."""
    r = client.post("/api/applications", headers=headers, json={**FORM, **overrides})
    assert r.status_code == 201, r.text
    app_id = r.json()["id"]
    assert r.json()["status"] == "taslak"
    for kind in uploads:
        r = client.post(f"/api/applications/{app_id}/documents/{kind}", headers=headers, files={"file": PDF})
        assert r.status_code == 200, r.text
    return client.post(f"/api/applications/{app_id}/submit", headers=headers)


def test_register_requires_school_email(client):
    r = client.post("/api/auth/register", json={"email": "x@gmail.com", "password": "sifre12345",
                                                "full_name": "Dış Kişi"})
    assert r.status_code == 400


def test_full_application_flow(client):
    student = login(client, "ayse@ogr.balikesir.edu.tr", name="Ayşe Yılmaz")
    hoca = login(client, "hoca@balikesir.edu.tr", name="Staj Komisyonu")

    # Taslak komisyona görünmez, EK-1 yüklenmeden gönderilemez
    draft = client.post("/api/applications", headers=student, json=FORM).json()
    assert client.get("/api/review/applications", headers=hoca).json() == []
    assert client.post(f"/api/applications/{draft['id']}/submit", headers=student).status_code == 400
    assert client.delete(f"/api/applications/{draft['id']}", headers=student).status_code == 204

    r = apply(client, student)
    assert r.status_code == 200, r.text
    app = r.json()
    assert app["status"] == "hoca_incelemesinde"
    assert app["end_date"] == "2026-08-14"  # 15 Temmuz tatili nedeniyle bir gün kaydı
    checks = {c["no"]: c for c in app["checks"]}
    assert len(checks) == 24
    assert checks[9]["result"] == "ok"
    assert checks[17]["source"] == "yz"

    # Öğrenci başkasının işlemini yapamaz
    assert client.post(f"/api/review/applications/{app['id']}/approve", headers=student, json={}).status_code == 403

    # Hoca düzeltme ister, not zorunlu
    assert client.post(f"/api/review/applications/{app['id']}/request-revision", headers=hoca,
                       json={}).status_code == 400
    r = client.post(f"/api/review/applications/{app['id']}/request-revision", headers=hoca,
                    json={"note": "Kaşe okunmuyor"})
    assert r.json()["status"] == "duzeltme_istendi"

    # Öğrenci bildirimi görür ve yeniden yükler
    notes = client.get("/api/notifications", headers=student).json()
    assert "Kaşe okunmuyor" in notes[0]["message"]
    assert client.put(f"/api/applications/{app['id']}", headers=student, json=FORM).status_code == 200
    client.post(f"/api/applications/{app['id']}/documents/ek1", headers=student,
                files={"file": ("ek1-v2.pdf", b"%PDF v2", "application/pdf")})
    r = client.post(f"/api/applications/{app['id']}/submit", headers=student)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "hoca_incelemesinde"
    # İncelemedeki başvuru değiştirilemez
    assert client.put(f"/api/applications/{app['id']}", headers=student, json=FORM).status_code == 409
    assert sum(d["active"] for d in r.json()["documents"] if d["kind"] == "ek1") == 1

    # Onay
    r = client.post(f"/api/review/applications/{app['id']}/approve", headers=hoca, json={})
    assert r.json()["status"] == "onaylandi"

    # İkinci öğrenci, ücretli staj
    student2 = login(client, "mehmet@ogr.balikesir.edu.tr", name="Mehmet Kaya")
    r = apply(client, student2, uploads=("ek1", "ek2"), full_name="Mehmet Kaya", email="mehmet@ogr.balikesir.edu.tr", paid=True,
              tax_no="1234567890", tax_office="Karesi", bank_name="Ziraat",
              iban="TR33 0006 1005 1978 6457 8413 26")
    app2 = r.json()
    client.post(f"/api/review/applications/{app2['id']}/approve", headers=hoca, json={})

    # Onaylanmamış başvuru gönderilemez; ikisi birlikte gönderilir
    before = len(list(OUTBOX.glob("*.eml")))
    r = client.post("/api/review/dispatch", headers=hoca, json={"application_ids": [app["id"], app2["id"]]})
    assert r.status_code == 201, r.text
    d = r.json()
    assert d["recipient"] == "mfstaj@balikesir.edu.tr"
    assert len(list(OUTBOX.glob("*.eml"))) > before

    excel = client.get(f"/api/review/dispatches/{d['id']}/excel", headers=hoca)
    assert excel.status_code == 200
    path = OUTBOX.parent / "check.xlsx"
    path.write_bytes(excel.content)
    ws = load_workbook(path).active
    rows = list(ws.values)
    assert list(rows[0]) == EK3_COLUMNS
    assert len(rows) == 3
    paid_row = next(r for r in rows[1:] if r[1] == "Mehmet Kaya")
    assert paid_row[-1].startswith("TR33")

    # İmzalı belge yüklenir
    r = client.post(f"/api/review/applications/{app['id']}/signed-document", headers=hoca,
                    files={"file": ("imzali.pdf", b"%PDF imzali", "application/pdf")})
    assert r.json()["status"] == "imzali_belge_yuklendi"
    history = [e["to_status"] for e in r.json()["events"]]
    assert history == ["taslak", "hoca_incelemesinde", "duzeltme_istendi", "hoca_incelemesinde", "onaylandi",
                       "buroya_gonderildi", "imzali_belge_yuklendi"]

    # Öğrenci başkasının başvurusunu göremez
    assert client.get(f"/api/applications/{app2['id']}", headers=student).status_code == 404


def test_paid_requires_ek2_info(client):
    student = login(client, "ali@ogr.balikesir.edu.tr")
    r = apply(client, student, paid=True)
    assert r.status_code == 400
    assert "EK-2" in r.json()["detail"]


def test_end_date_endpoint(client):
    student = login(client, "veli@ogr.balikesir.edu.tr")
    r = client.get("/api/calendar/end-date", headers=student, params={"start": "2026-07-20", "days": 20})
    assert r.json() == {"end_date": "2026-08-14", "earliest_summer_start": "2026-07-20"}


def test_demo_mode(client, monkeypatch):
    from app.config import get_settings
    from app.db import SessionLocal
    from app.seed import seed_demo_users

    assert client.get("/api/auth/demo").json() == {"enabled": False, "accounts": []}
    monkeypatch.setattr(get_settings(), "demo_mode", True)
    with SessionLocal() as db:
        seed_demo_users(db)
        seed_demo_users(db)  # ikinci çalıştırma hesapları çoğaltmaz
    accounts = client.get("/api/auth/demo").json()["accounts"]
    assert [a["label"] for a in accounts] == ["Demo öğrenci", "Demo hoca"]
    for a, role in zip(accounts, ["student", "commission"]):
        r = client.post("/api/auth/login", data={"username": a["email"], "password": a["password"]})
        assert r.status_code == 200
        me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {r.json()['access_token']}"})
        assert me.json()["role"] == role


def test_paid_requires_signed_ek2_and_donem_ici_requires_transcript(client):
    student = login(client, "zeynep@ogr.balikesir.edu.tr")
    bank = dict(tax_no="1234567890", tax_office="Karesi", bank_name="Ziraat", iban="TR33 0006 1005 1978 6457 8413 26")
    r = apply(client, student, uploads=("ek1",), paid=True, **bank)
    assert r.status_code == 400 and "EK-2" in r.json()["detail"]
    r = apply(client, student, uploads=("ek1", "ek2"), paid=True, **bank)
    assert r.status_code == 200, r.text

    donem = dict(kind="donem_ici", weekdays=[0, 2, 4], start_date="2027-03-01", internship_no=2)
    r = apply(client, student, **donem)
    assert r.status_code == 400 and "transkript" in r.json()["detail"]
    r = apply(client, student, uploads=("ek1", "ek2", "transkript"), **donem)
    assert r.status_code == 200, r.text


def test_unknown_document_kind(client):
    student = login(client, "can@ogr.balikesir.edu.tr")
    r = client.post("/api/applications", headers=student, json=FORM)
    r = client.post(f"/api/applications/{r.json()['id']}/documents/vesika", headers=student, files={"file": PDF})
    assert r.status_code == 404


def test_filled_forms_and_send(client):
    student = login(client, "deniz@ogr.balikesir.edu.tr", name="Deniz Ak")
    app = client.post("/api/applications", headers=student, json={**FORM, "paid": True, "iban": "TR33 0006 1005 1978 6457 8413 26"}).json()
    for form in ("ek1", "ek2"):
        r = client.get(f"/api/applications/{app['id']}/forms/{form}", headers=student)
        assert r.status_code == 200 and r.content.startswith(b"%PDF")
        assert r.headers["content-type"] == "application/pdf"
    r = client.get("/api/forms/blank/ek1a", headers=student)
    assert r.status_code == 200 and r.content.startswith(b"%PDF")

    before = set(OUTBOX.glob("*.eml"))
    r = client.post(f"/api/applications/{app['id']}/forms/ek1/send", headers=student,
                    json={"to": "ik@firma.com.tr", "note": "İmzalayıp geri gönderebilir misiniz?"})
    assert r.status_code == 200
    mail = (set(OUTBOX.glob("*.eml")) - before).pop().read_bytes()
    assert b"ik@firma.com.tr" in mail and b"application/pdf" in mail and b"Reply-To" in mail

    other = login(client, "baska@ogr.balikesir.edu.tr")
    assert client.get(f"/api/applications/{app['id']}/forms/ek1", headers=other).status_code == 404


def test_calendar_overview(client):
    student = login(client, "takvim@ogr.balikesir.edu.tr")
    years = client.get("/api/calendar/overview", headers=student).json()
    by = {y["year"]: y for y in years}
    assert {"2025-2026", "2026-2027"} <= set(by)
    y = by["2026-2027"]
    assert y["summer"]["earliest_start"] == "2027-07-05"  # bütünleme 28 Haz - 2 Tem 2027
    labels = [h["label"] for h in y["holidays"]]
    assert "Ramazan Bayramı" in labels and "Cumhuriyet Bayramı" in labels and "Zafer Bayramı" in labels
    assert by["2025-2026"]["summer"]["ends_before"] == "2026-09-14"


def test_defter_sicil_and_notifications(client):
    student = login(client, "zey@ogr.balikesir.edu.tr", name="Zey Test")
    hoca = login(client, "hoca@balikesir.edu.tr", name="Staj Komisyonu")
    r = apply(client, student, full_name="Zey Test", email="zey@ogr.balikesir.edu.tr")
    app_id = r.json()["id"]

    # Öğrenci gönderince hocaya bildirim düşer, silinebilir
    notes = client.get("/api/notifications", headers=hoca).json()
    assert any("başvurusunu gönderdi" in n["message"] for n in notes)
    assert client.delete(f"/api/notifications/{notes[0]['id']}", headers=student).status_code == 404
    assert client.delete(f"/api/notifications/{notes[0]['id']}", headers=hoca).status_code == 204

    # Defter, imzalı belge yüklenmeden yüklenemez
    up = lambda kind: client.post(f"/api/applications/{app_id}/documents/{kind}", headers=student,  # noqa: E731
                                  files={"file": (f"{kind}.pdf", b"%PDF d", "application/pdf")})
    assert up("defter").status_code == 409
    client.post(f"/api/review/applications/{app_id}/approve", headers=hoca, json={})
    client.post("/api/review/dispatch", headers=hoca, json={"application_ids": [app_id]})
    client.post(f"/api/review/applications/{app_id}/signed-document", headers=hoca,
                files={"file": ("imzali.pdf", b"%PDF imzali", "application/pdf")})

    assert client.post(f"/api/applications/{app_id}/defter/submit", headers=student).status_code == 400  # defter yok
    assert up("defter").status_code == 200
    r = client.post(f"/api/applications/{app_id}/defter/submit", headers=student)  # sicil fişi zorunlu değil
    assert r.json()["status"] == "defter_incelemede"
    assert any("defterini" in n["message"] for n in client.get("/api/notifications", headers=hoca).json())

    r = client.post(f"/api/review/applications/{app_id}/defter/request-revision", headers=hoca, json={"note": "Kaşe eksik"})
    assert r.json()["status"] == "defter_duzeltme_istendi" and r.json()["commission_note"] == "Kaşe eksik"
    assert up("defter").status_code == 200
    assert client.post(f"/api/applications/{app_id}/defter/submit", headers=student).json()["status"] == "defter_incelemede"
    # Elden gelen sicil fişini hoca yükler; defter özeti çıkar
    r = client.post(f"/api/review/applications/{app_id}/sicil", headers=hoca,
                    files={"file": ("sicil.pdf", b"%PDF sicil", "application/pdf")})
    assert r.status_code == 200 and any(d["kind"] == "sicil" and d["active"] for d in r.json()["documents"])
    r = client.get(f"/api/review/applications/{app_id}/defter-summary", headers=hoca)
    assert r.status_code == 200 and r.json()["summary"]
    assert client.get(f"/api/review/applications/{app_id}/defter-summary", headers=student).status_code == 403

    # Staj onaylanmadan aktarılamaz
    assert client.post("/api/review/transfer", headers=hoca, json={"application_ids": [app_id]}).status_code == 409
    r = client.post(f"/api/review/applications/{app_id}/defter/approve", headers=hoca, json={})
    assert r.json()["status"] == "staj_onaylandi"
    r = client.post("/api/review/transfer", headers=hoca, json={"application_ids": [app_id]})
    assert r.status_code == 200 and r.json()[0]["status"] == "aktarildi"
    assert any("Danışmanınızın" in n["message"] for n in client.get("/api/notifications", headers=student).json())
    x = client.get("/api/review/transfers/excel", headers=hoca)
    assert x.status_code == 200 and x.content[:2] == b"PK"


def test_unpaid_does_not_need_ek2(client):
    student = login(client, "ucretsiz@ogr.balikesir.edu.tr")
    r = apply(client, student, uploads=("ek1",), email="ucretsiz@ogr.balikesir.edu.tr")
    assert r.status_code == 200, r.text
