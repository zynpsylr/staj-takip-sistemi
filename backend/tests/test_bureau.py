from email import policy
from email.parser import BytesParser
from io import BytesIO
import smtplib

from openpyxl import load_workbook

from app.routers import commission
from conftest import OUTBOX, login
from test_flow import SIGNED, apply


def setup_apps(client):
    hoca = login(client, "hoca@balikesir.edu.tr")
    student = login(client, "ayse@ogr.balikesir.edu.tr")
    first = apply(client, student, full_name="Demo Bir", company_name="=1+1").json()
    second = apply(client, student, full_name="Demo İki", internship_no=2).json()
    assert client.post(f"/api/review/applications/{first['id']}/approve", headers=hoca, files={"file": SIGNED}).status_code == 200
    return hoca, student, first["id"], second["id"]


def test_bureau_batch_and_excel_are_commission_only(client, monkeypatch):
    hoca, student, first, second = setup_apps(client)
    config_url = "/api/review/dispatch/config"
    assert client.get(config_url, headers=student).status_code == 403
    config = client.get(config_url, headers=hoca).json()
    assert config["mode"] == "outbox" and "@" in config["recipient"]
    assert client.post("/api/review/dispatch", headers=student, json={"application_ids": [first]}).status_code == 403
    assert client.post("/api/review/dispatch", headers=hoca, json={"application_ids": [first, second]}).status_code == 409
    assert client.post(f"/api/review/applications/{second}/approve", headers=hoca, files={"file": SIGNED}).status_code == 200
    target = "stajburosu@example.org"
    before = set(OUTBOX.glob("*.eml"))
    sent = client.post("/api/review/dispatch", headers=hoca,
                       json={"application_ids": [first, second], "recipient": target})
    assert sent.status_code == 201, sent.text
    assert set(sent.json()["application_ids"]) == {first, second}
    attempts = [BytesParser(policy=policy.default).parsebytes(p.read_bytes())
                for p in set(OUTBOX.glob("*.eml")) - before]
    bureau = [message for message in attempts if target == str(message["To"])]
    assert len(bureau) == 1
    attachments = list(bureau[0].iter_attachments())
    assert len(attachments) == 1 and attachments[0].get_filename().endswith(".xlsx")
    excel = load_workbook(BytesIO(attachments[0].get_content()), read_only=True)
    assert excel.active["N2"].value == "=1+1" and excel.active["N2"].data_type == "s"
    assert excel.active.max_row == 3
    excel.close()
    assert client.get("/api/review/applications?status=onaylandi", headers=hoca).json() == []
    history = client.get("/api/review/dispatches", headers=hoca).json()
    assert len(history) == 1 and history[0]["recipient"] == target
    url = f"/api/review/dispatches/{history[0]['id']}/excel"
    assert client.get(url, headers=hoca).content == attachments[0].get_content()
    assert client.get(url, headers=student).status_code == 403
    mail_url = f"/api/review/dispatches/{history[0]['id']}/mail"
    assert client.get(mail_url, headers=student).status_code == 403
    assert client.get("/api/review/dispatches/999/mail", headers=hoca).status_code == 404
    mail = client.get(mail_url, headers=hoca).json()
    assert mail["recipient"] == target and mail["subject"] == str(bureau[0]["Subject"])
    assert mail["body"].strip() == bureau[0].get_body(("plain",)).get_content().strip()
    assert mail["attachment"] == attachments[0].get_filename() and len(mail["students"]) == 2
    # Metni saklanmamış eski gönderim: önce outbox'taki e-postadan okunur, o da yoksa bilinenler döner.
    from app.db import SessionLocal
    from app.models import Dispatch
    with SessionLocal() as db:
        db.get(Dispatch, history[0]["id"]).body = None
        db.commit()
    old = client.get(mail_url, headers=hoca).json()
    assert old["subject"] == mail["subject"] and old["body"].strip() == mail["body"].strip()
    monkeypatch.setattr(commission, "find_outbox_mail", lambda name: None)
    bare = client.get(mail_url, headers=hoca).json()
    assert bare["body"] is None and bare["recipient"] == target and len(bare["students"]) == 2
    assert client.post("/api/review/dispatch", headers=hoca, json={"application_ids": [first]}).status_code == 409
    notes = client.get("/api/notifications", headers=student).json()
    assert any("sigorta girişi için staj bürosuna" in n["message"] for n in notes)


def test_bureau_mail_failure_preserves_approval(client, monkeypatch):
    hoca, student, first, _ = setup_apps(client)
    before = client.get("/api/notifications", headers=student).json()
    def fail(*args, **kwargs):
        raise smtplib.SMTPConnectError(421, "private test-only details")
    monkeypatch.setattr(commission, "send_mail", fail)
    r = client.post("/api/review/dispatch", headers=hoca, json={"application_ids": [first]})
    assert r.status_code == 502 and "private" not in r.text
    assert client.get(f"/api/applications/{first}", headers=hoca).json()["status"] == "onaylandi"
    assert client.get("/api/review/dispatches", headers=hoca).json() == []
    assert client.get("/api/notifications", headers=student).json() == before


def test_api_times_are_marked_utc(client):
    from datetime import datetime, timedelta, timezone

    hoca, student, first, _ = setup_apps(client)
    assert client.post("/api/review/dispatch", headers=hoca, json={"application_ids": [first]}).status_code == 201
    dispatch = client.get("/api/review/dispatches", headers=hoca).json()[0]
    app = client.get(f"/api/applications/{first}", headers=student).json()
    times = [dispatch["created_at"],
             client.get(f"/api/review/dispatches/{dispatch['id']}/mail", headers=hoca).json()["created_at"],
             client.get("/api/notifications", headers=student).json()[0]["created_at"],
             app["created_at"], app["submitted_at"], app["events"][0]["created_at"], app["documents"][0]["uploaded_at"]]
    for value in times:
        t = datetime.fromisoformat(value)
        assert t.utcoffset() == timedelta(0), value
        assert abs(datetime.now(timezone.utc) - t) < timedelta(minutes=5)


def test_bureau_email_setting_is_saved_and_used(client):
    hoca, student, first, _ = setup_apps(client)
    assert client.get("/api/review/settings", headers=student).status_code == 403
    assert client.put("/api/review/settings", headers=student, json={"staj_burosu_email": "x@example.org"}).status_code == 403
    assert client.put("/api/review/settings", headers=hoca, json={"staj_burosu_email": "yanlis"}).status_code == 422
    r = client.put("/api/review/settings", headers=hoca, json={"staj_burosu_email": "yeni.buro@example.org"})
    assert r.status_code == 200 and r.json()["staj_burosu_email"] == "yeni.buro@example.org"
    assert client.get("/api/review/settings", headers=hoca).json()["staj_burosu_email"] == "yeni.buro@example.org"
    assert client.get("/api/review/dispatch/config", headers=hoca).json()["recipient"] == "yeni.buro@example.org"
    before = set(OUTBOX.glob("*.eml"))
    sent = client.post("/api/review/dispatch", headers=hoca, json={"application_ids": [first]})
    assert sent.status_code == 201 and sent.json()["recipient"] == "yeni.buro@example.org"
    new = [BytesParser(policy=policy.default).parsebytes(p.read_bytes()) for p in set(OUTBOX.glob("*.eml")) - before]
    assert any(str(m["To"]) == "yeni.buro@example.org" for m in new)


def test_bureau_preview_then_edited_mail_is_sent(client):
    hoca, student, first, second = setup_apps(client)
    url, params = "/api/review/dispatch/preview", {"ids": [first]}
    assert client.get(url, headers=student, params=params).status_code == 403
    assert client.get(f"{url}/excel", headers=student, params=params).status_code == 403
    assert client.get(url, headers=hoca).status_code == 422
    assert client.get(url, headers=hoca, params={"ids": [first, second]}).status_code == 409
    before = set(OUTBOX.glob("*.eml"))
    preview = client.get(url, headers=hoca, params=params).json()
    assert preview["mode"] == "outbox" and "@" in preview["recipient"]
    assert "1 öğrenci" in preview["subject"] and "Demo Bir" in preview["body"]
    excel = load_workbook(BytesIO(client.get(f"{url}/excel", headers=hoca, params=params).content), read_only=True)
    assert excel.active["B2"].value == "Demo Bir" and excel.active.max_row == 2
    excel.close()
    # Önizleme hiçbir şey göndermez ve kaydetmez.
    assert set(OUTBOX.glob("*.eml")) == before
    assert client.get("/api/review/dispatches", headers=hoca).json() == []

    for bad in ({"subject": "  "}, {"subject": "Konu\nBcc: x@example.org"}, {"body": " "}):
        assert client.post("/api/review/dispatch", headers=hoca,
                           json={"application_ids": [first], **bad}).status_code == 422
    text = preview["body"] + "\n\nNot: Çarşamba gününe kadar yapılabilir mi?"
    sent = client.post("/api/review/dispatch", headers=hoca,
                       json={"application_ids": [first], "subject": "Acil: sigorta girişi", "body": text})
    assert sent.status_code == 201, sent.text
    new = [BytesParser(policy=policy.default).parsebytes(p.read_bytes()) for p in set(OUTBOX.glob("*.eml")) - before]
    bureau = [m for m in new if str(m["To"]) == preview["recipient"]]
    assert len(bureau) == 1 and str(bureau[0]["Subject"]) == "Acil: sigorta girişi"
    assert bureau[0].get_body(("plain",)).get_content().strip() == text
    mail = client.get(f"/api/review/dispatches/{sent.json()['id']}/mail", headers=hoca).json()
    assert mail["subject"] == "Acil: sigorta girişi" and mail["body"] == text
