from datetime import date, datetime, timezone
from io import BytesIO

from openpyxl import load_workbook
from sqlalchemy import select, text

from app.db import Base, SessionLocal, add_missing_columns, make_engine
from app.models import Application, DocKind, Document, Role, Status, User
from app.schemas import ApplicationIn
from app.services.excel import COMPLETED_COLUMNS
from conftest import login
from test_flow import FORM


def test_completed_filters_and_download_are_identical_and_private(client):
    hoca = login(client, "hoca@balikesir.edu.tr")
    student = login(client, "ayse@ogr.balikesir.edu.tr")
    expected = []
    when = datetime(2027, 8, 12, 22, 15, tzinfo=timezone.utc)
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.role == Role.STUDENT))
        for number, (status, receipt, active_defter) in enumerate([
            (Status.STAJ_ONAYLANDI, when, True),
            (Status.AKTARILDI, when, True),
            (Status.STAJ_ONAYLANDI, None, True),
            (Status.STAJ_ONAYLANDI, when, False),
            (Status.DEFTER_INCELEMEDE, when, True),
            (Status.ONAYLANDI, when, True),
            (Status.STAJ_ONAYLANDI, when, None),
        ], 1):
            values = ApplicationIn(**{**FORM, "full_name": f"Demo {number}", "student_no": f"00000000{number}",
                                      "company_name": "=1+1"}).model_dump()
            a = Application(**values, student_id=user.id, status=status,
                            sicil_received_at=receipt, end_date=date(2027, 7, 30))
            db.add(a)
            db.flush()
            if active_defter is not None:
                db.add(Document(application=a, kind=DocKind.DEFTER, active=active_defter,
                                original_name="demo.pdf", stored_path="/dummy/example.pdf",
                                content_type="application/pdf", uploaded_by=user.id))
            if number <= 2:
                expected.append(a.id)
        db.commit()

    list_url, excel_url = "/api/review/completed", "/api/review/completed/excel"
    assert client.get(list_url).status_code == 401
    assert client.get(list_url, headers=student).status_code == 403
    assert client.get(excel_url, headers=student).status_code == 403
    rows = client.get(list_url, headers=hoca).json()
    assert [a["id"] for a in rows] == expected
    assert rows[0]["sicil_received_at"].endswith("Z")
    assert {a["status"] for a in rows} == {"staj_onaylandi", "aktarildi"}
    assert {"tc_no", "phone", "iban", "email", "documents"}.isdisjoint(rows[0])
    response = client.get(excel_url, headers=hoca)
    assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
    wb = load_workbook(BytesIO(response.content), read_only=True)
    ws = wb.active
    values = list(ws.values)
    assert list(values[0]) == COMPLETED_COLUMNS
    assert [row[0] for row in values[1:]] == [a["full_name"] for a in rows]
    assert [row[1] for row in values[1:]] == [a["student_no"] for a in rows]
    assert [row[-1] for row in values[1:]] == ["Komisyon onayladı", "Danışmana aktarıldı"]
    assert ws["D2"].data_type == "s" and ws["D2"].value == "=1+1"
    assert ws["H2"].value.date() == date(2027, 8, 13)
    wb.close()
    assert [a["status"] for a in client.get(list_url, headers=hoca).json()] == ["staj_onaylandi", "aktarildi"]


def test_empty_export_has_headers_only(client):
    hoca = login(client, "hoca@balikesir.edu.tr")
    assert client.get("/api/review/completed", headers=hoca).json() == []
    r = client.get("/api/review/completed/excel", headers=hoca)
    workbook = load_workbook(BytesIO(r.content), read_only=True)
    assert list(workbook.active.values) == [tuple(COMPLETED_COLUMNS)]
    workbook.close()


def test_existing_db_receipt_column_is_nullable_and_not_invented(tmp_path):
    engine = make_engine(f"sqlite:///{tmp_path / 'legacy.db'}")
    Base.metadata.create_all(engine)
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE applications DROP COLUMN sicil_received_at"))
    assert add_missing_columns(engine) == ["applications.sicil_received_at"]
    assert add_missing_columns(engine) == []
    with engine.connect() as conn:
        cols = conn.execute(text("PRAGMA table_info(applications)")).mappings()
        col = next(c for c in cols if c["name"] == "sicil_received_at")
        assert not col["notnull"] and col["dflt_value"] is None
    engine.dispose()
