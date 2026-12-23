"""The Postgres cursor wrapper must offer what the app calls on a SQLite cursor, and a crash must still reach the page as a readable error."""
import re
from pathlib import Path

from fastapi.testclient import TestClient

from app import db
from app.main import app, create_app

APP = Path(__file__).resolve().parent.parent / "app"


class FakeCursor:
    rowcount = 1

    def __init__(self, rows, description=("id",)):
        self.rows, self.description = list(rows), description

    def fetchone(self):
        return self.rows.pop(0) if self.rows else None

    def fetchall(self):
        rows, self.rows = self.rows, []
        return rows


def test_the_wrapper_has_every_cursor_method_the_app_calls():
    used = {m for f in APP.rglob("*.py") if f.name != "db.py"
            for m in re.findall(r"\.(fetch\w+|lastrowid|rowcount)\b", f.read_text(encoding="utf-8"))}
    cursor = db._PgCursor(FakeCursor([{"id": 1}]), "SELECT 1")
    assert "fetchone" in used and [m for m in used if not hasattr(cursor, m)] == []


def test_fetchone_reads_one_row_and_nothing_after_a_write():
    cursor = db._PgCursor(FakeCursor([{"id": 1}, {"id": 2}]), "SELECT id FROM t")
    assert cursor.fetchone() == {"id": 1} and cursor.fetchall() == [{"id": 2}] and cursor.fetchone() is None
    assert db._PgCursor(FakeCursor([], description=None), "UPDATE t SET a = 1").fetchone() is None


def test_a_question_mark_inside_quoted_text_is_not_a_blank():
    sql = db._pg_sql("SELECT 'What is recall?' , '50%' FROM t WHERE a = ? AND b LIKE ?")
    assert sql == "SELECT 'What is recall?' , '50%%' FROM t WHERE a = %s AND b LIKE %s"


def test_a_crash_answers_with_cors_headers_and_the_plain_message():
    crashing = create_app()

    @crashing.get("/boom")
    def boom():
        raise RuntimeError("secret detail")
    res = TestClient(crashing, raise_server_exceptions=False).get("/boom", headers={"origin": "https://example.com"})
    assert res.status_code == 500 and res.headers.get("access-control-allow-origin")
    assert res.json() == {"error": "Something went wrong on the server.", "code": "internal_error"}


def test_remove_a_file_over_http():
    client = TestClient(app)
    token = client.post("/api/guest").json()["token"]
    head = {"Authorization": f"Bearer {token}"}
    client.post("/api/demo/seed", headers=head)
    subjects = client.get("/api/subjects", headers=head).json()["subjects"]
    file_id, target = subjects[0]["files"][0]["id"], subjects[1]["id"]
    assert client.put(f"/api/documents/{file_id}/subject", json={"subject_id": target}, headers=head).status_code == 200
    assert client.delete(f"/api/documents/{file_id}", headers=head).status_code == 200
