from datetime import date, timedelta
from io import BytesIO

import pytest
from pypdf import PdfReader

from app.services import submission_policy
from conftest import login
from test_flow import FORM, PDF


@pytest.mark.parametrize("remaining,state", [(15, "normal"), (14, "esnek"), (10, "esnek"), (9, "kapali")])
def test_delivery_boundary_on_submit_and_live_calendar(client, monkeypatch, remaining, state):
    start = date.fromisoformat(FORM["start_date"])
    monkeypatch.setattr(submission_policy, "today", lambda: start - timedelta(days=remaining))
    student = login(client, "ayse@ogr.balikesir.edu.tr")
    r = client.get("/api/calendar/end-date", headers=student, params={"start": str(start), "days": 20})
    assert r.json()["delivery"]["state"] == state
    assert r.json()["delivery"]["days_left"] == remaining
    draft = client.post("/api/applications", headers=student, json=FORM)
    assert draft.status_code == 201
    app_id = draft.json()["id"]
    assert client.post(f"/api/applications/{app_id}/documents/ek1", headers=student, files={"file": PDF}).status_code == 200
    r = client.post(f"/api/applications/{app_id}/submit", headers=student)
    if state == "kapali":
        assert r.status_code == 400 and "en az 10 takvim günü" in r.json()["detail"]
        assert client.get(f"/api/applications/{app_id}", headers=student).json()["status"] == "taslak"
    else:
        assert r.status_code == 200
        assert r.json()["status"] == "hoca_incelemesinde"
        assert all(check["no"] != 13 for check in r.json()["checks"])


@pytest.mark.parametrize("work_days", [19.5, 20.5, 40])
def test_summer_submit_requires_exactly_twenty_work_days(client, work_days):
    student = login(client, "ayse@ogr.balikesir.edu.tr")
    draft = client.post("/api/applications", headers=student, json={**FORM, "work_days": work_days})
    assert draft.status_code == 201
    app_id = draft.json()["id"]
    assert client.post(f"/api/applications/{app_id}/documents/ek1", headers=student, files={"file": PDF}).status_code == 200
    r = client.post(f"/api/applications/{app_id}/submit", headers=student)
    assert r.status_code == 400 and "tam 20 iş günü" in r.json()["detail"]


def test_kdys_preview_overlays_do_not_change_official_pdf(client):
    student = login(client, "ayse@ogr.balikesir.edu.tr")
    r = client.get("/api/forms/layout/ek1", headers=student)
    assert r.status_code == 200
    assert {f["key"] for f in r.json()["fields"] if f["key"].startswith("preview_")} == {
        "preview_document_no", "preview_publication_date", "preview_revision_date", "preview_revision_no", "preview_page_no"
    }
    r = client.get("/api/forms/blank/ek1", headers=student)
    assert "KDYS.FR.0400" in PdfReader(BytesIO(r.content)).pages[0].extract_text()
    draft = client.post("/api/applications", headers=student, json=FORM)
    r = client.get(f"/api/applications/{draft.json()['id']}/forms/ek1", headers=student)
    assert r.status_code == 200
    assert "KDYS.FR.0400" in PdfReader(BytesIO(r.content)).pages[0].extract_text()
