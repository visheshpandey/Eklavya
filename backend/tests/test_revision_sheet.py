"""Night before the exam: the cram plan (pure), revision sheets (stored, remade only when notes change), the Today flag."""
from datetime import timedelta

import conftest  # noqa: F401  (isolated DB before the app is imported)
import pytest

from app import accounts, auth, db
from app.ai import gemini
from app.domain.cram import BLOCK_MINUTES, build_cram
from app.services import progress_data
from main import app  # noqa: F401
from tests.test_live import client

NOTES = ("Normal forms: normalization removes redundancy from tables and keeps data consistent. " * 6).encode()
SHEET = {"definitions": [{"term": "1NF", "meaning": "atomic values"}], "formulas": [], "must_know": ["No repeating groups"]}


@pytest.fixture()
def student():
    token = client.post("/api/guest").json()["token"]
    yield {"Authorization": f"Bearer {token}"}, auth.read_token(token)
    accounts.erase_user(auth.read_token(token))


@pytest.fixture()
def fake(monkeypatch):
    calls = {"sheet": 0}

    def call(system, prompt, *a, **k):
        if '"topics"' in prompt:
            return {"success": True, "data": {"topics": ["Normal forms"]}}
        if "revision sheet" in prompt:
            calls["sheet"] += 1
            return {"success": True, "data": SHEET}
        return {"success": False, "error": "not needed"}
    monkeypatch.setattr(gemini, "call_llm_json", call)
    return calls


def upload(headers, text=NOTES):
    return client.post("/api/upload-document", files={"file": ("n.txt", text, "text/plain")}, headers=headers).json()


def _topics():
    return [{"topic_id": 1, "topic": "Known well", "mastery": 90, "asked": 0}, {"topic_id": 2, "topic": "Asked and weak", "mastery": 20, "asked": 3},
            {"topic_id": 3, "topic": "Weak, never asked", "mastery": 20, "asked": 0}, {"topic_id": 4, "topic": "Asked, known", "mastery": 80, "asked": 3}]


# ---- the pure plan

def test_asked_most_and_known_least_comes_first():
    plan = build_cram(_topics(), 1)
    studied = [b["topic"] for b in plan["blocks"] if b["kind"] == "study"]
    assert studied[0] == "Asked and weak" and "Weak, never asked" in studied and "Known well" in [t["topic"] for t in plan["skip"]]


def test_blocks_are_25_minutes_with_breaks_and_fit_the_hours():
    plan = build_cram([{"topic_id": i, "topic": f"T{i}", "mastery": 10, "asked": 0} for i in range(20)], 3)
    blocks = plan["blocks"]
    assert all(b["end"] - b["start"] == BLOCK_MINUTES for b in blocks if b["kind"] == "study")
    assert blocks[-1]["end"] <= 180 and blocks[-1]["kind"] == "study"
    assert [b["kind"] for b in blocks[:2]] == ["study", "break"]
    breaks = [b["end"] - b["start"] for b in blocks if b["kind"] == "break"]
    assert breaks[:4] == [5, 5, 5, 15]
    assert plan["topics_covered"] + len(plan["skip"]) == 20 and plan["skip"]


def test_a_long_night_covers_everything_and_skips_nothing():
    plan = build_cram(_topics(), 8)
    assert plan["skip"] == [] and plan["topics_covered"] == 4


def test_no_time_is_an_error():
    with pytest.raises(ValueError):
        build_cram(_topics(), 0)


# ---- the route

def test_the_cram_route_plans_the_students_own_topics(student, fake):
    headers, uid = student
    upload(headers)
    plan = client.post("/api/cram", json={"hours": 2}, headers=headers).json()
    assert plan["blocks"][0]["topic"] == "Normal forms"
    assert client.post("/api/cram", json={"hours": 0}, headers=headers).status_code == 422


def test_sheets_are_made_once_and_again_only_when_notes_change(student, fake):
    headers, uid = student
    sid = upload(headers)["subject_id"]
    first = client.get(f"/api/revision-sheets/{sid}", headers=headers).json()
    assert first["sheets"][0]["definitions"][0]["term"] == "1NF" and fake["sheet"] == 1
    client.get(f"/api/revision-sheets/{sid}", headers=headers)
    assert fake["sheet"] == 1                      # stored, not made again
    client.post("/api/upload-document", files={"file": ("m.txt", NOTES + b" Normal forms also need keys.", "text/plain")}, data={"subject_id": str(sid)}, headers=headers)
    client.get(f"/api/revision-sheets/{sid}", headers=headers)
    assert fake["sheet"] == 2                      # the notes changed


def test_a_sheet_shows_open_mistakes_and_most_asked_questions(student, fake):
    headers, uid = student
    info = upload(headers)
    sid, topic = info["subject_id"], info["topics_found"][0]["id"]
    db.execute("INSERT INTO misconceptions (user_id, topic_id, misconception_text, label, severity) VALUES (?, ?, 'thinks 2NF is about keys only', 'x', 'low')", (uid, topic))
    db.execute("INSERT INTO papers (user_id, subject_id, title) VALUES (?, ?, 'p')", (uid, sid))
    pid = db.one("SELECT MAX(id) AS id FROM papers")["id"]
    db.execute("INSERT INTO written_questions (user_id, topic_id, paper_id, subject_id, question, marks, source) VALUES (?, ?, ?, ?, 'Define normalization.', 2, 'paper')", (uid, topic, pid, sid))
    sheet = client.get(f"/api/revision-sheets/{sid}", headers=headers).json()["sheets"][0]
    assert sheet["mistakes"][0]["text"].startswith("thinks 2NF") and sheet["asked"][0]["question"] == "Define normalization."


def test_when_gemini_is_down_the_sheet_is_left_out_not_an_error(student, monkeypatch):
    headers, uid = student
    monkeypatch.setattr(gemini, "call_llm_json", lambda *a, **k: {"success": True, "data": {"topics": ["Normal forms"]}} if '"topics"' in a[1] else {"success": False, "error": "503 UNAVAILABLE"})
    sid = upload(headers)["subject_id"]
    reply = client.get(f"/api/revision-sheets/{sid}", headers=headers)
    assert reply.status_code == 200 and reply.json()["sheets"] == [] and reply.json()["unavailable"] == 1


def test_other_students_get_not_found_for_sheets(student, fake):
    headers, uid = student
    sid = upload(headers)["subject_id"]
    other = {"Authorization": "Bearer " + client.post("/api/guest").json()["token"]}
    assert client.get(f"/api/revision-sheets/{sid}", headers=other).status_code == 404
    assert client.post("/api/cram", json={"hours": 2, "subject_id": sid}, headers=other).status_code == 404


def test_today_offers_cram_two_days_before_an_exam_and_deleting_the_account_erases_sheets(student, fake):
    headers, uid = student
    sid = upload(headers)["subject_id"]
    far = (progress_data.local_today() + timedelta(days=10)).isoformat()
    near = (progress_data.local_today() + timedelta(days=2)).isoformat()
    client.patch(f"/api/subjects/{sid}", json={"exam_date": far}, headers=headers)
    assert client.get("/api/today", headers=headers).json()["cram"] is False
    client.patch(f"/api/subjects/{sid}", json={"exam_date": near}, headers=headers)
    assert client.get("/api/today", headers=headers).json()["cram"] is True
    client.get(f"/api/revision-sheets/{sid}", headers=headers)
    accounts.erase_user(uid)
    assert db.one("SELECT COUNT(*) AS n FROM revision_sheets WHERE user_id = ?", (uid,))["n"] == 0
