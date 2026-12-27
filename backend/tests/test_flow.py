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
SIGNED = ("imzali.pdf", b"%PDF imzali", "application/pdf")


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
    assert len(checks) == 23 and 13 not in checks
    assert checks[9]["result"] == "ok"
    assert checks[17]["source"] == "yz"

    # Öğrenci başkasının işlemini yapamaz
    assert client.post(f"/api/review/applications/{app['id']}/approve", headers=student, files={"file": SIGNED}).status_code == 403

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
    r = client.post(f"/api/applications/{app['id']}/submit", headers=student, json={"note": "Adresi düzelttim"})
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "hoca_incelemesinde"
    # Öğrencinin hocaya notu işlem geçmişinde görünür
    assert r.json()["events"][-1]["note"] == "Öğrenci notu: Adresi düzelttim"
    assert any("Öğrenci notu: Adresi düzelttim" in n["message"] for n in client.get("/api/notifications", headers=hoca).json())
    # İncelemedeki başvuru değiştirilemez
    assert client.put(f"/api/applications/{app['id']}", headers=student, json=FORM).status_code == 409
    assert sum(d["active"] for d in r.json()["documents"] if d["kind"] == "ek1") == 1

    # Onay
    r = client.post(f"/api/review/applications/{app['id']}/approve", headers=hoca, files={"file": SIGNED})
    assert r.json()["status"] == "onaylandi"

    # İkinci öğrenci, ücretli staj
    student2 = login(client, "mehmet@ogr.balikesir.edu.tr", name="Mehmet Kaya")
    r = apply(client, student2, uploads=("ek1", "ek2"), full_name="Mehmet Kaya", email="mehmet@ogr.balikesir.edu.tr", paid=True,
              tax_no="1234567890", tax_office="Karesi", bank_name="Ziraat",
              iban="TR33 0006 1005 1978 6457 8413 26")
    app2 = r.json()
    client.post(f"/api/review/applications/{app2['id']}/approve", headers=hoca, files={"file": SIGNED})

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

    # İmzalı belge onayda eklendi; gönderimden sonra ayrı adım yok
    r = client.get(f"/api/applications/{app['id']}", headers=student)
    assert r.json()["status"] == "buroya_gonderildi"
    history = [e["to_status"] for e in r.json()["events"]]
    assert history == ["taslak", "hoca_incelemesinde", "duzeltme_istendi", "hoca_incelemesinde", "onaylandi",
                       "buroya_gonderildi"]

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
    assert r.json() == {
        "end_date": "2026-08-14", "earliest_summer_start": "2026-07-20",
        "delivery": {"days_left": 19, "state": "normal",
                     "normal_deadline": "2026-07-05", "final_deadline": "2026-07-10"},
    }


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


def staj_bitti(monkeypatch, day="2026-08-20"):
    from datetime import date
    from app.services import submission_policy
    monkeypatch.setattr(submission_policy, "today", lambda: date.fromisoformat(day))


def test_defter_sicil_and_notifications(client, monkeypatch):
    student = login(client, "zey@ogr.balikesir.edu.tr", name="Zey Test")
    hoca = login(client, "hoca@balikesir.edu.tr", name="Staj Komisyonu")
    r = apply(client, student, full_name="Zey Test", email="zey@ogr.balikesir.edu.tr")
    app_id = r.json()["id"]

    # Öğrenci gönderince hocaya bildirim düşer, silinebilir
    notes = client.get("/api/notifications", headers=hoca).json()
    assert any("başvurusunu gönderdi" in n["message"] for n in notes)
    assert client.delete(f"/api/notifications/{notes[0]['id']}", headers=student).status_code == 404
    assert client.delete(f"/api/notifications/{notes[0]['id']}", headers=hoca).status_code == 204

    # Defter onaydan önce yüklenemez; onaydan sonra ("Staj" adımı) yüklenir
    up = lambda kind: client.post(f"/api/applications/{app_id}/documents/{kind}", headers=student,  # noqa: E731
                                  files={"file": (f"{kind}.pdf", b"%PDF d", "application/pdf")})
    assert up("defter").status_code == 409
    client.post(f"/api/review/applications/{app_id}/approve", headers=hoca, files={"file": SIGNED})
    # Defter stajın bitimine (14.08.2026) 1 gün kala açılır; daha önce yüklenemez ve gönderilemez
    staj_bitti(monkeypatch, "2026-08-12")
    early = up("defter")
    assert early.status_code == 409 and "13.08.2026" in early.json()["detail"]
    assert client.post(f"/api/applications/{app_id}/defter/submit", headers=student).status_code == 409
    staj_bitti(monkeypatch, "2026-08-13")
    assert up("defter").status_code == 200
    client.post("/api/review/dispatch", headers=hoca, json={"application_ids": [app_id]})

    r = client.post(f"/api/applications/{app_id}/defter/submit", headers=student)  # sicil fişi zorunlu değil
    assert r.json()["status"] == "defter_incelemede"
    assert any("defterini" in n["message"] for n in client.get("/api/notifications", headers=hoca).json())

    r = client.post(f"/api/review/applications/{app_id}/defter/request-revision", headers=hoca, json={"note": "Kaşe eksik"})
    assert r.json()["status"] == "defter_duzeltme_istendi" and r.json()["commission_note"] == "Kaşe eksik"
    rejected = client.post(f"/api/applications/{app_id}/defter/submit", headers=student)
    assert rejected.status_code == 400 and "yeni defter" in rejected.json()["detail"]
    assert client.get(f"/api/applications/{app_id}", headers=student).json()["status"] == "defter_duzeltme_istendi"
    assert up("defter").status_code == 200
    assert client.post(f"/api/applications/{app_id}/defter/submit", headers=student).json()["status"] == "defter_incelemede"
    assert up("sicil").status_code == 403
    # Elden gelen sicil fişini hoca yükler; defter özeti çıkar
    r = client.post(f"/api/review/applications/{app_id}/sicil", headers=hoca,
                    files={"file": ("sicil.pdf", b"%PDF sicil", "application/pdf")})
    assert r.status_code == 200 and any(d["kind"] == "sicil" and d["active"] for d in r.json()["documents"])
    sicil_id = next(d["id"] for d in r.json()["documents"] if d["kind"] == "sicil")
    assert r.json()["sicil_received_at"] is None  # Tarama, elden teslim kaydı sayılmaz.
    assert client.get(f"/api/documents/{sicil_id}", headers=hoca).status_code == 200
    assert client.get(f"/api/documents/{sicil_id}", headers=student).status_code == 404
    assert all(d["kind"] != "sicil" for d in client.get(f"/api/applications/{app_id}", headers=student).json()["documents"])
    r = client.get(f"/api/review/applications/{app_id}/defter-summary", headers=hoca)
    assert r.status_code == 200 and r.json()["summary"]
    assert client.get(f"/api/review/applications/{app_id}/defter-summary", headers=student).status_code == 403

    assert client.post(f"/api/review/applications/{app_id}/defter/approve", headers=hoca, json={}).status_code == 409
    receipt_url = f"/api/review/applications/{app_id}/sicil-received"
    assert client.post(receipt_url, headers=student).status_code == 403
    receipt = client.post(receipt_url, headers=hoca).json()
    repeated = client.post(receipt_url, headers=hoca).json()
    assert receipt["sicil_received_at"] and repeated["sicil_received_at"] == receipt["sicil_received_at"]
    assert len([e for e in repeated["events"] if "sicil fişi teslim alındı" in (e["note"] or "")]) == 1
    assert client.get("/api/review/completed", headers=hoca).json() == []
    r = client.post(f"/api/review/applications/{app_id}/defter/approve", headers=hoca, json={"note": "Eline sağlık"})
    assert r.json()["status"] == "staj_onaylandi"
    assert "Eline sağlık" in client.get("/api/notifications", headers=student).json()[0]["message"]
    completed = client.get("/api/review/completed", headers=hoca).json()
    assert len(completed) == 1 and completed[0]["id"] == app_id and completed[0]["status"] == "staj_onaylandi"
    assert client.get(f"/api/applications/{app_id}", headers=student).json()["sicil_received_at"]
    assert client.get("/api/review/completed/excel", headers=hoca).status_code == 200
    assert client.get(f"/api/applications/{app_id}", headers=hoca).json()["status"] == "staj_onaylandi"


def test_unpaid_does_not_need_ek2(client):
    student = login(client, "ucretsiz@ogr.balikesir.edu.tr")
    r = apply(client, student, uploads=("ek1",), email="ucretsiz@ogr.balikesir.edu.tr")
    assert r.status_code == 200, r.text


def test_dev_login_only_in_demo_mode(client, monkeypatch):
    from app.config import get_settings

    path = "/api/auth/dev-login"
    other = login(client, "once@ogr.balikesir.edu.tr")
    login(client, "hoca@balikesir.edu.tr")
    for role in ("student", "commission"):
        assert client.post(path, json={"role": role}).status_code == 404

    def email(role):
        r = client.post(path, json={"role": role})
        assert r.status_code == 200, r.text
        return client.get("/api/auth/me", headers={"Authorization": f"Bearer {r.json()['access_token']}"}).json()["email"]

    monkeypatch.setattr(get_settings(), "demo_mode", True)
    assert email("student") == client.get("/api/auth/me", headers=other).json()["email"]
    login(client, "test@ogr.balikesir.edu.tr")
    assert email("student") == "test@ogr.balikesir.edu.tr"
    login(client, "ogrenci@ogr.balikesir.edu.tr")
    assert email("student") == "ogrenci@ogr.balikesir.edu.tr"
    assert email("commission") == "hoca@balikesir.edu.tr"
    assert client.post(path, json={"role": "admin"}).status_code == 422


def test_empty_draft_saved_but_not_submitted(client):
    h = login(client, "bos@ogr.balikesir.edu.tr")
    r = client.post("/api/applications", json={"kind": "yaz", "work_days": 20}, headers=h)
    assert r.status_code == 201, r.text
    app = r.json()
    assert app["start_date"] is app["end_date"] is app["birth_date"] is None
    url = f"/api/applications/{app['id']}"
    for form in ("ek1", "ek2", "ek3"):
        assert client.get(f"{url}/forms/{form}", headers=h).status_code == 200
    assert client.put(url, json={"kind": "yaz", "work_days": 20, "full_name": "Boş Taslak"}, headers=h).status_code == 200
    r = client.post(f"{url}/documents/ek1", files={"file": ("ek1.pdf", b"%PDF-1.4", "application/pdf")}, headers=h)
    assert r.status_code == 200, r.text
    r = client.post(f"{url}/submit", headers=h)
    assert r.status_code == 400
    for name in ("doğum tarihi", "staj başlama tarihi", "e-posta", "işyeri adı"):
        assert name in r.json()["detail"]


def test_allow_null_keeps_rows(tmp_path):
    from sqlalchemy import inspect, text

    from app.db import allow_null, make_engine

    e = make_engine(f"sqlite:///{(tmp_path / 'eski.db').as_posix()}")
    with e.begin() as c:
        c.execute(text("CREATE TABLE applications (id INTEGER NOT NULL, birth_date DATE NOT NULL, name VARCHAR(9) NOT NULL, PRIMARY KEY (id))"))
        c.execute(text("CREATE INDEX ix_ad ON applications (name)"))
        c.execute(text("CREATE TABLE belge (id INTEGER PRIMARY KEY, app INTEGER REFERENCES applications (id))"))
        c.execute(text("INSERT INTO applications VALUES (7, '2003-04-05', 'a')"))
        c.execute(text("INSERT INTO belge VALUES (1, 7)"))
    assert allow_null(e, "applications", ("birth_date",)) == ["birth_date"]
    assert allow_null(e, "applications", ("birth_date",)) == []
    with e.begin() as c:
        c.execute(text("INSERT INTO applications VALUES (8, NULL, 'b')"))
        assert [tuple(r) for r in c.execute(text("SELECT * FROM applications"))] == [(7, "2003-04-05", "a"), (8, None, "b")]
        assert c.execute(text("PRAGMA foreign_key_check")).fetchall() == []
        assert "applications_yeni" not in c.execute(text("SELECT sql FROM sqlite_master WHERE name='belge'")).scalar()
    assert [i["name"] for i in inspect(e).get_indexes("applications")] == ["ix_ad"]
    e.dispose()


def test_no_internship_count_limit(client):
    """Staj sayısı sınırı yok: üçüncü başvuru da gönderilebilir."""
    h = login(client, "sinir@ogr.balikesir.edu.tr")
    drafts = [client.post("/api/applications", headers=h, json=FORM).json()["id"] for _ in range(3)]
    for app_id in drafts:
        assert client.post(f"/api/applications/{app_id}/documents/ek1", headers=h, files={"file": PDF}).status_code == 200
        assert client.post(f"/api/applications/{app_id}/submit", headers=h).status_code == 200


def test_approval_sends_signed_document(client, monkeypatch):
    import smtplib
    from email import policy
    from email.parser import BytesParser

    from app.services import workflow

    student = login(client, "onay@ogr.balikesir.edu.tr")
    hoca = login(client, "hoca@balikesir.edu.tr")
    app_id = apply(client, student, uploads=("ek1",), email="onay@ogr.balikesir.edu.tr").json()["id"]
    url = f"/api/review/applications/{app_id}/approve"
    state = lambda: client.get(f"/api/applications/{app_id}", headers=student).json()  # noqa: E731
    signed = lambda: [d for d in state()["documents"] if d["kind"] == "imzali_kabul" and d["active"]]  # noqa: E731

    # İmzalı belge olmadan ya da e-posta gitmeden onay kaydedilmez
    assert client.post(url, headers=hoca).status_code == 400
    assert client.post(url, headers=hoca, files={"file": ("not.txt", b"x", "text/plain")}).status_code == 400

    def fail(*args, **kwargs):
        raise smtplib.SMTPConnectError(421, "gizli ayrinti")

    with monkeypatch.context() as m:
        m.setattr(workflow, "send_mail", fail)
        r = client.post(url, headers=hoca, files={"file": SIGNED})
    assert r.status_code == 502 and "gizli" not in r.text
    assert state()["status"] == "hoca_incelemesinde" and not signed()

    before = set(OUTBOX.glob("*.eml"))
    r = client.post(url, headers=hoca, files={"file": SIGNED}, data={"note": "Başarılar"})
    assert r.status_code == 200, r.text
    mails = [BytesParser(policy=policy.default).parsebytes(p.read_bytes()) for p in set(OUTBOX.glob("*.eml")) - before]
    assert len(mails) == 1 and str(mails[0]["To"]) == "onay@ogr.balikesir.edu.tr"
    files = list(mails[0].iter_attachments())
    assert [(a.get_filename(), a.get_content_type(), a.get_content()) for a in files] == [
        ("imzali.pdf", "application/pdf", SIGNED[1])]
    assert state()["status"] == "onaylandi" and state()["events"][-1]["note"] == "Başarılar"
    assert "Başarılar" in mails[0].get_body(("plain",)).get_content()
    assert "Başarılar" in client.get("/api/notifications", headers=student).json()[0]["message"]
    assert client.get(f"/api/documents/{signed()[0]['id']}", headers=student).content == SIGNED[1]
    assert client.post(url, headers=hoca, files={"file": SIGNED}).status_code == 409

    # Onay geri alınırsa eski imzalı belge geçersiz olur
    client.post(f"/api/review/applications/{app_id}/request-revision", headers=hoca, json={"note": "Tarih yanlış"})
    assert state()["status"] == "duzeltme_istendi" and not signed()


def test_revision_lists_selected_documents(client, monkeypatch):
    import smtplib
    from email import policy
    from email.parser import BytesParser

    from app.services import workflow

    student = login(client, "duzelt@ogr.balikesir.edu.tr")
    hoca = login(client, "hoca@balikesir.edu.tr")
    app = apply(client, student, email="duzelt@ogr.balikesir.edu.tr").json()
    url = f"/api/review/applications/{app['id']}/request-revision"
    ids = {d["kind"]: d["id"] for d in app["documents"]}
    assert client.post(url, headers=hoca, json={"note": " ", "document_ids": [ids["ek1"]]}).status_code == 400
    assert client.post(url, headers=hoca, json={"note": "x", "document_ids": [9999]}).status_code == 400

    def fail(*args, **kwargs):
        raise smtplib.SMTPConnectError(421, "gizli ayrinti")

    with monkeypatch.context() as m:
        m.setattr(workflow, "send_mail", fail)
        assert client.post(url, headers=hoca, json={"note": "x"}).status_code == 502
    assert client.get(f"/api/applications/{app['id']}", headers=student).json()["status"] == "hoca_incelemesinde"

    before = set(OUTBOX.glob("*.eml"))
    r = client.post(url, headers=hoca, json={"note": "Kaşe okunmuyor", "document_ids": [ids["ek1"]]})
    assert r.status_code == 200, r.text
    mail = BytesParser(policy=policy.default).parsebytes((set(OUTBOX.glob("*.eml")) - before).pop().read_bytes())
    texts = [mail.get_body(("plain",)).get_content(),
             client.get("/api/notifications", headers=student).json()[0]["message"],
             client.get(f"/api/applications/{app['id']}", headers=student).json()["commission_note"]]
    for text in texts:
        assert "Kaşe okunmuyor" in text and "Düzeltilecek belgeler: EK-1 (imzalı)" in text and "EK-2" not in text


def test_unsent_approved_stays_on_bureau_list(client, monkeypatch):
    """Büroya gönderilmeden defter gönderilse de başvuru Staj Bürosu listesinde kalır ve gönderilebilir."""
    student = login(client, "buro@ogr.balikesir.edu.tr", name="Buro Test")
    hoca = login(client, "hoca@balikesir.edu.tr", name="Staj Komisyonu")
    app_id = apply(client, student, full_name="Buro Test", email="buro@ogr.balikesir.edu.tr").json()["id"]
    client.post(f"/api/review/applications/{app_id}/approve", headers=hoca, files={"file": SIGNED})
    staj_bitti(monkeypatch)
    assert client.post(f"/api/applications/{app_id}/documents/defter", headers=student,
                       files={"file": ("d.pdf", b"%PDF d", "application/pdf")}).status_code == 200
    assert client.post(f"/api/applications/{app_id}/defter/submit", headers=student).json()["status"] == "defter_incelemede"
    pending = client.get("/api/review/dispatch/pending", headers=hoca).json()
    assert app_id in [a["id"] for a in pending]
    # Hocanın listesindeki etiket Staj Bürosu listesiyle aynı kuralı kullanır; öğrenciye bu bilgi gitmez
    assert client.get("/api/review/applications", headers=hoca).json()[0]["bureau_state"] == "bekliyor"
    assert client.get(f"/api/applications/{app_id}", headers=hoca).json()["bureau_state"] == "bekliyor"
    assert client.get(f"/api/applications/{app_id}", headers=student).json()["bureau_state"] is None
    r = client.post("/api/review/dispatch", headers=hoca, json={"application_ids": [app_id]})
    assert r.status_code == 201, r.text
    assert app_id not in [a["id"] for a in client.get("/api/review/dispatch/pending", headers=hoca).json()]
    listed = client.get("/api/review/applications", headers=hoca).json()[0]
    assert listed["status"] == "defter_incelemede" and listed["bureau_state"] == "gonderildi"
    # Durum değişmese de gönderim işlem geçmişine yazılır ve öğrenciye bildirim gider
    events = client.get(f"/api/applications/{app_id}", headers=hoca).json()["events"]
    assert events[-1]["note"] == "Staj bürosuna gönderildi" and events[-1]["from_status"] == events[-1]["to_status"]
    assert "staj bürosuna gönderilmiştir" in client.get("/api/notifications", headers=student).json()[0]["message"]


def test_commission_edits_calendar_and_links(client):
    from app.db import SessionLocal
    from app.seed import seed_calendar
    hoca = login(client, "hoca@balikesir.edu.tr")
    student = login(client, "takvimci@ogr.balikesir.edu.tr")
    entry = {"kind": "sinav", "start": "2028-01-03", "end": "2028-01-14", "label": "2027-2028 Güz yarıyıl sonu sınavları"}
    assert client.post("/api/calendar", headers=student, json=entry).status_code == 403
    assert client.post("/api/calendar", headers=hoca, json={**entry, "label": "  "}).status_code == 422
    assert client.post("/api/calendar", headers=hoca, json={**entry, "end": "2028-01-01"}).status_code == 400
    assert client.post("/api/calendar", headers=hoca, json=entry).status_code == 201

    # Hocanın sildiği hazır kayıt uygulama yeniden başlayınca geri gelmez
    seeded = next(e for e in client.get("/api/calendar", headers=hoca).json() if e["label"] == "Kurban Bayramı")
    assert client.delete(f"/api/calendar/{seeded['id']}", headers=hoca).status_code == 204
    with SessionLocal() as db:
        seed_calendar(db)
    labels = [(e["label"], e["start"]) for e in client.get("/api/calendar", headers=student).json()]
    assert (seeded["label"], seeded["start"]) not in labels and (entry["label"], entry["start"]) in labels

    link = {"year": "2027-2028", "url": "https://baunwebapi.balikesir.edu.tr/uploads/ornek.pdf"}
    assert client.post("/api/calendar/links", headers=student, json=link).status_code == 403
    assert client.post("/api/calendar/links", headers=hoca, json={**link, "url": "javascript:alert(1)"}).status_code == 422
    assert client.post("/api/calendar/links", headers=hoca, json={**link, "year": "2027"}).status_code == 422
    assert client.post("/api/calendar/links", headers=hoca, json=link).status_code == 201
    assert client.get("/api/calendar/links", headers=student).json() == [link]
    assert client.delete("/api/calendar/links/2027-2028", headers=student).status_code == 403
    assert client.delete("/api/calendar/links/2027-2028", headers=hoca).status_code == 204
    assert client.get("/api/calendar/links", headers=hoca).json() == []
