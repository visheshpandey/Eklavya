"""Past lessons and the tutor that remembers: lesson notes from a transcript, boards kept with their lesson, the student note, minutes left."""
from datetime import datetime, timedelta, timezone

import conftest  # noqa: F401  (isolated DB before the app is imported)
import pytest

from app import accounts, auth, db
from app.agents import lesson_notes
from app.ai import gemini
from app.ai.live import build_system_prompt
from app.config import settings
from app.services import student_context, voice_limit
from main import app  # noqa: F401
from tests.test_live import client


@pytest.fixture()
def student():
    token = client.post("/api/guest").json()["token"]
    yield {"Authorization": f"Bearer {token}"}, auth.read_token(token)
    accounts.erase_user(auth.read_token(token))


def a_lesson(uid, turns=6):
    sid = db.execute("INSERT INTO voice_sessions (user_id, mode, language, study_mode, turns) VALUES (?, 'gemini-live', 'hinglish', 'learn', ?)", (uid, turns))
    for i in range(turns):
        db.execute("INSERT INTO transcripts (session_id, role, text) VALUES (?, ?, ?)", (sid, "user" if i % 2 else "tutor", f"line {i} about third normal form"))
    return sid


@pytest.fixture()
def notes_ok(monkeypatch):
    monkeypatch.setattr(gemini, "call_llm_json", lambda *a, **k: {"success": True, "data": {
        "title": "Third normal form", "points": ["3NF removes transitive dependency", "It needs 2NF first"], "hard": ["Transitive dependency"], "next_step": "Try BCNF"}})


def test_a_finished_call_becomes_lesson_notes_with_its_boards(student, notes_ok):
    headers, uid = student
    sid = a_lesson(uid)
    db.execute("INSERT INTO boards (user_id, title, kind, data, session_id) VALUES (?, 'Keys', 'steps', '{}', ?)", (uid, sid))
    lesson_notes.write(uid, sid)
    lesson_notes.write(uid, sid)   # written once
    listed = client.get("/api/lessons", headers=headers).json()["lessons"]
    assert len(listed) == 1 and listed[0]["title"] == "Third normal form" and listed[0]["next_step"] == "Try BCNF"
    full = client.get(f"/api/lessons/{listed[0]['id']}", headers=headers).json()
    assert len(full["transcript"]) == 6 and [b["title"] for b in full["boards"]] == ["Keys"]
    assert client.delete(f"/api/lessons/{listed[0]['id']}", headers=headers).status_code == 200
    assert client.get("/api/lessons", headers=headers).json()["lessons"] == []


def test_a_very_short_call_has_no_notes(student, notes_ok):
    headers, uid = student
    assert lesson_notes.write(uid, a_lesson(uid, turns=2)) is None


def test_another_student_cannot_open_or_delete_a_lesson(student, notes_ok):
    headers, uid = student
    lesson_notes.write(uid, a_lesson(uid))
    note = client.get("/api/lessons", headers=headers).json()["lessons"][0]["id"]
    other = {"Authorization": "Bearer " + client.post("/api/guest").json()["token"]}
    assert client.get(f"/api/lessons/{note}", headers=other).status_code == 404
    assert client.delete(f"/api/lessons/{note}", headers=other).status_code == 404
    assert client.get("/api/lessons", headers=other).json()["lessons"] == []


def test_the_tutor_note_has_the_last_lesson_and_the_viva_gets_only_a_name(student, notes_ok):
    headers, uid = student
    db.execute("UPDATE users SET name = 'Asha Rao' WHERE id = ?", (uid,))
    lesson_notes.write(uid, a_lesson(uid))
    note = student_context.note(uid, "free")
    assert "Asha" in note and "Last lesson: Third normal form" in note and "Try BCNF" in note
    assert student_context.note(uid, "viva") == "The student's name is Asha."
    prompt = build_system_prompt("hinglish", [], "free", student_note=note)
    assert "never read it out" in prompt and "Try BCNF" in prompt
    assert "Try BCNF" not in build_system_prompt("hinglish", [], "free")


def test_voice_minutes_left_counts_down(student):
    headers, uid = student
    assert voice_limit.minutes_left(uid) == settings.daily_voice_minutes
    start = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=5)
    db.execute("INSERT INTO voice_sessions (user_id, started_at, ended_at) VALUES (?, ?, ?)", (uid, start.strftime("%Y-%m-%d %H:%M:%S"), datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")))
    left = client.get("/api/voice/minutes-left", headers=headers).json()
    assert left["daily_minutes"] == settings.daily_voice_minutes and left["minutes_left"] <= settings.daily_voice_minutes - 4


def test_deleting_the_account_removes_lessons(student, notes_ok):
    headers, uid = student
    lesson_notes.write(uid, a_lesson(uid))
    accounts.erase_user(uid)
    assert db.one("SELECT COUNT(*) AS n FROM lesson_notes WHERE user_id = ?", (uid,))["n"] == 0
