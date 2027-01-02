"""Onaylanan stajda değişiklik, iptal ve sağlık raporu talepleri."""
from datetime import date

import pytest

from app.services import submission_policy
from conftest import login
from test_flow import PDF, SIGNED, apply

RAPOR = ("rapor.pdf", b"%PDF rapor", "application/pdf")


@pytest.fixture()
def ctx(client):
    ali = login(client, "ali@ogr.balikesir.edu.tr")
    hoca = login(client, "hoca@balikesir.edu.tr")
    app = apply(client, ali).json()
    r = client.post(f"/api/review/applications/{app['id']}/approve", headers=hoca, files={"file": SIGNED})
    assert r.json()["status"] == "onaylandi"
    return client, ali, hoca, app["id"]


def ask(client, h, app_id, kind, reason="İşyeri tarihi değiştirdi"):
    return client.post(f"/api/applications/{app_id}/requests", headers=h, json={"kind": kind, "reason": reason})


def decide(client, h, app, accept, **body):
    rid = app["requests"][-1]["id"]
    return client.post(f"/api/review/applications/{app['id']}/requests/{rid}", headers=h, json={"accept": accept, **body})


def report(client, h, app_id, start, end, file=RAPOR):
    return client.post(f"/api/applications/{app_id}/reports", headers=h, data={"start": start, "end": end},
                       files={"file": file})


def test_degisiklik_kabul_yeni_form_ve_yeniden_buro(ctx):
    client, ali, hoca, app_id = ctx
    assert client.post("/api/review/dispatch", headers=hoca, json={"application_ids": [app_id]}).status_code == 201
    app = ask(client, ali, app_id, "degisiklik").json()
    assert app["status"] == "buroya_gonderildi" and app["requests"][0]["status"] == "bekliyor"
    assert any("değişiklik talebi" in n["message"] for n in client.get("/api/notifications", headers=hoca).json())
    assert ask(client, ali, app_id, "iptal").status_code == 409  # aynı anda tek talep

    app = decide(client, hoca, app, True, note="Uygun").json()
    assert app["status"] == "duzeltme_istendi" and "Uygun" in app["commission_note"]
    assert not any(d["active"] for d in app["documents"] if d["kind"] in ("ek1", "ek2", "imzali_kabul"))
    assert decide(client, hoca, app, True).status_code == 409
    # Eski imzalı form yetmez
    assert client.post(f"/api/applications/{app_id}/submit", headers=ali).status_code == 400
    client.post(f"/api/applications/{app_id}/documents/ek1", headers=ali, files={"file": PDF})
    assert client.post(f"/api/applications/{app_id}/submit", headers=ali).status_code == 200
    app = client.post(f"/api/review/applications/{app_id}/approve", headers=hoca, files={"file": SIGNED}).json()
    assert app["bureau_state"] == "bekliyor"
    assert client.post("/api/review/dispatch", headers=hoca, json={"application_ids": [app_id]}).status_code == 201
    assert client.get(f"/api/applications/{app_id}", headers=hoca).json()["bureau_state"] == "gonderildi"


def test_iptal_ret_sonra_kabul(ctx):
    client, ali, hoca, app_id = ctx
    app = ask(client, ali, app_id, "iptal").json()
    assert client.post(f"/api/review/applications/{app_id}/request-revision", headers=hoca,
                       json={"note": "x"}).status_code == 409
    assert decide(client, hoca, app, False).status_code == 400  # ret gerekçesiz olmaz
    app = decide(client, hoca, app, False, note="Belge ekle").json()
    assert app["status"] == "onaylandi" and app["requests"][0]["response"] == "Belge ekle"
    app = ask(client, ali, app_id, "iptal").json()
    app = decide(client, hoca, app, True).json()
    assert app["status"] == "iptal_edildi" and app["bureau_state"] is None
    assert client.get("/api/review/dispatch/pending", headers=hoca).json() == []
    assert ask(client, ali, app_id, "iptal").status_code == 409
    r = client.post("/api/chat", json={"message": "Başvurum ne durumda?"}, headers=ali)
    assert "İptal edildi" in r.json()["answer"]


def test_rapor_kabul_bitisi_uzatir(ctx, monkeypatch):
    client, ali, hoca, app_id = ctx  # staj 20.07 - 14.08.2026
    assert report(client, ali, app_id, "2026-07-22", "2026-07-24").status_code == 409  # staj başlamadı
    monkeypatch.setattr(submission_policy, "today", lambda: date(2026, 7, 22))
    assert ask(client, ali, app_id, "degisiklik").status_code == 409
    assert report(client, ali, app_id, "2026-09-01", "2026-09-02").status_code == 400
    assert report(client, ali, app_id, "2026-07-24", "2026-07-22").status_code == 400
    assert report(client, ali, app_id, "2026-07-24", "2026-07-27", ("a.txt", b"x", "text/plain")).status_code == 400
    app = report(client, ali, app_id, "2026-07-24", "2026-07-27").json()  # cuma - pazartesi: 2 iş günü
    assert app["requests"][0]["missed_days"] is None
    seen = client.get(f"/api/applications/{app_id}", headers=hoca).json()
    assert seen["requests"][0]["missed_days"] == 2 and seen["requests"][0]["suggested_end"] == "2026-08-18"
    doc = next(d for d in seen["documents"] if d["kind"] == "rapor")
    assert client.get(f"/api/documents/{doc['id']}", headers=hoca).content == RAPOR[1]
    assert decide(client, hoca, seen, True, end_date="2026-08-10").status_code == 400
    app = decide(client, hoca, client.get(f"/api/applications/{app_id}", headers=hoca).json(), True).json()
    assert app["end_date"] == "2026-08-18" and app["status"] == "onaylandi"
    # İkinci rapor ilkini silmez; günler birlikte hesaplanır
    report(client, ali, app_id, "2026-07-27", "2026-07-28")
    seen = client.get(f"/api/applications/{app_id}", headers=hoca).json()
    assert seen["requests"][1]["suggested_end"] == "2026-08-19"
    assert sum(d["active"] for d in seen["documents"] if d["kind"] == "rapor") == 2


def test_geri_cekme_ve_yetki(ctx, monkeypatch):
    client, ali, hoca, app_id = ctx
    veli = login(client, "veli@ogr.balikesir.edu.tr")
    assert ask(client, veli, app_id, "iptal").status_code == 404
    assert ask(client, ali, app_id, "iptal", "  ").status_code == 422
    app = ask(client, ali, app_id, "iptal").json()
    rid = app["requests"][0]["id"]
    assert decide(client, ali, app, True).status_code == 403
    assert client.delete(f"/api/applications/{app_id}/requests/{rid}", headers=veli).status_code == 404
    monkeypatch.setattr(submission_policy, "today", lambda: date(2026, 8, 14))
    client.post(f"/api/applications/{app_id}/documents/defter", headers=ali, files={"file": PDF})
    assert client.post(f"/api/applications/{app_id}/defter/submit", headers=ali).status_code == 409  # talep bekliyor
    app = client.delete(f"/api/applications/{app_id}/requests/{rid}", headers=ali).json()
    assert app["requests"][0]["status"] == "geri_cekildi"
    assert app["handover_deadline"] == "2026-10-13"
    assert client.post(f"/api/applications/{app_id}/defter/submit", headers=ali).status_code == 200
