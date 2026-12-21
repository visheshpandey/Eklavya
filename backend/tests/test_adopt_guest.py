"""A guest who signs up keeps their own notes and progress; the sample notes never move; signing in to an older account brings
the guest's notes only when asked; only a private guest is ever moved."""
import re

import conftest  # noqa: F401  (isolated DB before the app is imported)
import pytest

from app import accounts, auth, db
from app.config import settings
from main import app  # noqa: F401
from tests.test_live import client

PASSWORD = "long-enough-1"


def _guest():
    token = client.post("/api/guest").json()["token"]
    return {"Authorization": f"Bearer {token}"}, auth.read_token(token)


def _student_work(user_id: int) -> dict:
    """A guest's own file with a topic, a question, an answer, mastery, a card, a doubt and a voice call.
    The file is called ml_notes.txt on purpose: that is the sample's old name, and a student's own file must survive it."""
    doc = db.execute("INSERT INTO documents (user_id, file_name) VALUES (?, ?)", (user_id, "ml_notes.txt"))
    topic = db.execute("INSERT INTO topics (document_id, topic_name) VALUES (?, ?)", (doc, "Normal forms"))
    db.execute("INSERT INTO chunks (document_id, topic_id, heading, text) VALUES (?, ?, ?, ?)", (doc, topic, "Intro", "2NF removes partial dependency."))
    question = db.execute(
        "INSERT INTO quiz_questions (topic_id, question, options, correct, explanation, misconceptions) VALUES (?, ?, ?, ?, ?, ?)",
        (topic, "Which form removes partial dependency?", db.dumps(["A. 1NF", "B. 2NF", "C. 3NF", "D. BCNF"]), "B", "2NF does.", db.dumps({})))
    db.execute("INSERT INTO learner_mastery (user_id, topic_id, mastery_score) VALUES (?, ?, ?)", (user_id, topic, 72))
    db.execute("INSERT INTO quiz_attempts (user_id, topic_id, question_id, question, student_answer, is_correct) VALUES (?, ?, ?, ?, ?, ?)",
               (user_id, topic, question, "Which form removes partial dependency?", "B", 1))
    db.execute("INSERT INTO flashcards (user_id, topic_id, front, back, source) VALUES (?, ?, ?, ?, 'notes')", (user_id, topic, "2NF?", "No partial dependency"))
    db.execute("INSERT INTO doubts (user_id, question, answer, topic) VALUES (?, ?, ?, ?)", (user_id, "what is 2NF", "an answer", "Normal forms"))
    db.execute("INSERT INTO voice_sessions (user_id, started_at, ended_at, mode) VALUES (?, ?, ?, ?)",
               (user_id, "2026-12-20 10:00:00", "2026-12-20 10:10:00", "tutor"))
    return {"document": doc, "topic": topic, "question": question}


def _count(table: str, user_id: int) -> int:
    return db.one(f"SELECT COUNT(*) AS n FROM {table} WHERE user_id = ?", (user_id,))["n"]


def _signup(email: str, headers=None):
    return client.post("/api/auth/signup", headers=headers or {}, json={"name": "Asha", "email": email, "password": PASSWORD})


@pytest.fixture()
def made():
    """Accounts the test made, removed afterwards so other tests start clean."""
    ids = []
    yield ids
    for user_id in ids:
        if db.one("SELECT id FROM users WHERE id = ?", (user_id,)):
            accounts.erase_user(user_id)


def test_signing_up_brings_the_guests_own_work(made):
    headers, guest_id = _guest()
    ids = _student_work(guest_id)
    res = _signup("adopt-asha@example.test", headers)
    assert res.status_code == 200 and res.json()["adopted"] == {"notes": 1}
    account = res.json()["user"]["id"]
    made.append(account)
    for table in ("documents", "learner_mastery", "quiz_attempts", "flashcards", "doubts", "voice_sessions"):
        assert _count(table, account) == 1, table
    assert db.one("SELECT user_id FROM documents WHERE id = ?", (ids["document"],))["user_id"] == account   # the very same file
    assert db.one("SELECT COUNT(*) AS n FROM chunks WHERE document_id = ?", (ids["document"],))["n"] == 1   # with its text
    assert db.one("SELECT id FROM users WHERE id = ?", (guest_id,)) is None                                 # the guest is gone
    assert client.get("/api/dashboard", headers=headers).status_code == 401                                 # and so is its old token
    signed_in = {"Authorization": f"Bearer {res.json()['token']}"}
    assert client.get(f"/api/topics/{ids['topic']}", headers=signed_in).status_code == 200                  # the account opens it


def test_the_sample_notes_never_move_into_an_account(made):
    headers, guest_id = _guest()
    own = _student_work(guest_id)
    assert client.post("/api/demo/seed", headers=headers).status_code == 200
    assert db.one("SELECT COUNT(*) AS n FROM documents WHERE user_id = ? AND source_url LIKE 'demo:%'", (guest_id,))["n"] == 3
    res = _signup("adopt-demo@example.test", headers)
    account = res.json()["user"]["id"]
    made.append(account)
    assert res.json()["adopted"] == {"notes": 1}
    assert [d["id"] for d in db.query("SELECT id FROM documents WHERE user_id = ?", (account,))] == [own["document"]]   # only the student's own
    assert [r["topic_id"] for r in db.query("SELECT topic_id FROM learner_mastery WHERE user_id = ?", (account,))] == [own["topic"]]
    assert _count("quiz_attempts", account) == 1 and _count("flashcards", account) == 1                      # no sample progress or cards
    assert db.one("SELECT COUNT(*) AS n FROM documents WHERE source_url LIKE 'demo:%' AND user_id = ?", (account,))["n"] == 0


def test_a_guest_who_only_tried_the_sample_starts_the_account_empty(made):
    headers, guest_id = _guest()
    assert client.post("/api/demo/seed", headers=headers).status_code == 200
    res = _signup("adopt-onlydemo@example.test", headers)
    account = res.json()["user"]["id"]
    made.append(account)
    assert res.json()["adopted"] == {"notes": 0}
    assert _count("documents", account) == 0 and _count("learner_mastery", account) == 0 and _count("quiz_attempts", account) == 0


def test_the_guests_settings_become_the_accounts(made):
    headers, guest_id = _guest()
    db.execute("UPDATE users SET preferred_language = ?, daily_study_minutes = ?, target_exam_date = ? WHERE id = ?", ("hindi", 45, "2027-01-20", guest_id))
    account = _signup("adopt-settings@example.test", headers).json()["user"]["id"]
    made.append(account)
    row = db.one("SELECT preferred_language, daily_study_minutes, target_exam_date FROM users WHERE id = ?", (account,))
    assert (row["preferred_language"], row["daily_study_minutes"], row["target_exam_date"]) == ("hindi", 45, "2027-01-20")


def test_signing_in_to_an_older_account_brings_the_notes_only_when_asked(made):
    old = _signup("adopt-old@example.test").json()["user"]["id"]
    made.append(old)
    headers, guest_id = _guest()
    _student_work(guest_id)
    plain = client.post("/api/auth/login", headers=headers, json={"email": "adopt-old@example.test", "password": PASSWORD})
    assert plain.status_code == 200 and "adopted" not in plain.json()
    assert db.one("SELECT id FROM users WHERE id = ?", (guest_id,)) and _count("documents", guest_id) == 1 and _count("documents", old) == 0
    asked = client.post("/api/auth/login", headers=headers, json={"email": "adopt-old@example.test", "password": PASSWORD, "bring_guest": True})
    assert asked.status_code == 200 and asked.json()["adopted"] == {"notes": 1}
    assert _count("documents", old) == 1 and db.one("SELECT id FROM users WHERE id = ?", (guest_id,)) is None


def test_only_a_private_guest_is_ever_moved(made):
    first = _signup("adopt-real@example.test")
    real = first.json()["user"]["id"]
    made.append(real)
    real_headers = {"Authorization": f"Bearer {first.json()['token']}"}
    real_work = _student_work(real)
    second = _signup("adopt-second@example.test", real_headers)   # signing up while carrying a REAL account's token
    made.append(second.json()["user"]["id"])
    assert second.status_code == 200 and "adopted" not in second.json()
    assert db.one("SELECT user_id FROM documents WHERE id = ?", (real_work["document"],))["user_id"] == real   # nothing moved
    new = second.json()["user"]["id"]
    assert accounts.adopt_guest(real, new) == {"notes": 0} and _count("documents", real) == 1                 # not even when asked directly
    assert accounts.adopt_guest(settings.demo_user_id, new) == {"notes": 0}                                    # nor the shared demo student
    assert db.one("SELECT id FROM users WHERE id = ?", (settings.demo_user_id,))


def test_a_failed_move_leaves_the_guest_whole_and_the_signup_still_works(made, monkeypatch):
    headers, guest_id = _guest()
    _student_work(guest_id)
    monkeypatch.setattr(accounts, "ADOPTED_TABLES", ("documents", "no_such_table"))   # the second statement fails after the first ran
    res = _signup("adopt-fail@example.test", headers)
    made.append(res.json()["user"]["id"])
    assert res.status_code == 200 and "adopted" not in res.json()                      # the account exists and works
    assert db.one("SELECT id FROM users WHERE id = ?", (guest_id,)) and _count("documents", guest_id) == 1   # the guest is untouched
    assert _count("documents", res.json()["user"]["id"]) == 0


def test_a_guests_own_notes_are_counted_without_the_sample_notes(made):
    headers, guest_id = _guest()
    made.append(guest_id)
    assert client.get("/api/auth/me", headers=headers).json()["own_notes"] == 0
    _student_work(guest_id)
    assert client.post("/api/demo/seed", headers=headers).status_code == 200
    me = client.get("/api/auth/me", headers=headers).json()
    assert me["guest"] is True and me["own_notes"] == 1   # the sign-in form offers to bring 1 note, not the 3 samples


def _tables_with_user_id() -> set:
    found = set(re.findall(r"CREATE TABLE IF NOT EXISTS (\w+) \((?:(?!\);).)*?\buser_id\b", db.SCHEMA, re.S))
    return found | {table for table, column, _ in db.MIGRATIONS if column == "user_id"}


def test_every_table_with_a_user_id_is_either_moved_or_deliberately_left():
    decided = set(accounts.ADOPTED_TABLES) | set(accounts.NOT_ADOPTED)
    assert _tables_with_user_id() == decided, (
        "A table with a user_id column was added or removed: decide whether a guest's rows in it move to the account "
        "(accounts.ADOPTED_TABLES) or are left behind (accounts.NOT_ADOPTED), and keep accounts.erase_user in step")
    assert not set(accounts.ADOPTED_TABLES) & set(accounts.NOT_ADOPTED)
