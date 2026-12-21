"""One student cannot read or change another student's notes by guessing ids: every id route answers "not found" (never the text)."""
import conftest  # noqa: F401  (isolated DB before the app is imported)
import pytest

from app import accounts, auth, db
from main import app  # noqa: F401
from tests.test_live import client

SECRET = "ZEBRA-SECRET passage about normal forms that only its owner may read"
WATCHED = ("quiz_attempts", "learner_mastery", "flashcards", "doubts", "misconceptions")


def _guest():
    token = client.post("/api/guest").json()["token"]
    return {"Authorization": f"Bearer {token}"}, auth.read_token(token)


def _seed(user_id: int) -> dict:
    doc = db.execute("INSERT INTO documents (user_id, file_name) VALUES (?, ?)", (user_id, "private-notes.pdf"))
    topic = db.execute("INSERT INTO topics (document_id, topic_name) VALUES (?, ?)", (doc, "Normal forms"))
    db.execute("INSERT INTO chunks (document_id, topic_id, heading, text) VALUES (?, ?, ?, ?)", (doc, topic, "Intro", SECRET))
    question = db.execute(
        "INSERT INTO quiz_questions (topic_id, question, options, correct, explanation, misconceptions) VALUES (?, ?, ?, ?, ?, ?)",
        (topic, "Which normal form removes partial dependency?", db.dumps(["A. 1NF", "B. 2NF", "C. 3NF", "D. BCNF"]), "B",
         "2NF removes partial dependency.", db.dumps({})))
    return {"document": doc, "topic": topic, "question": question}


def _counts() -> dict:
    return {table: db.one(f"SELECT COUNT(*) AS n FROM {table}")["n"] for table in WATCHED}


@pytest.fixture()
def students():
    (owner, owner_id), (other, other_id) = _guest(), _guest()
    ids = _seed(owner_id)
    yield owner, other, ids
    for user_id in (owner_id, other_id):
        accounts.erase_user(user_id)


def _calls(ids: dict):
    """Every route that takes a topic, question or file number from the caller."""
    return [
        ("GET", f"/api/topics/{ids['topic']}", None),
        ("POST", "/api/quiz/generate", {"topic_id": ids["topic"], "count": 1}),
        ("POST", "/api/quiz/submit", {"question_id": ids["question"], "student_answer": "B"}),
        ("POST", "/api/flashcards/generate", {"topic_id": ids["topic"]}),
        ("POST", "/api/tutor/ask", {"question": "what is 2NF", "document_id": ids["document"]}),
    ]


@pytest.mark.parametrize("who", ["another student", "someone not signed in"])
def test_nobody_else_can_open_a_students_notes_by_number(students, who):
    owner, other, ids = students
    headers = other if who == "another student" else {}   # no token = the shared demo student, who owns none of this
    before = _counts()
    for method, path, body in _calls(ids):
        res = client.request(method, path, headers=headers, json=body)
        assert res.status_code == 404, f"{who}: {method} {path} answered {res.status_code}"
        assert "ZEBRA" not in res.text and "partial dependency" not in res.text
    assert _counts() == before, "a refused call must not write an attempt, mastery, card or doubt for the caller"


def test_the_owner_still_reaches_their_own_notes(students):
    owner, _other, ids = students
    topic = client.get(f"/api/topics/{ids['topic']}", headers=owner)
    assert topic.status_code == 200 and "ZEBRA" in topic.text
    asked = client.post("/api/quiz/generate", headers=owner, json={"topic_id": ids["topic"], "count": 1})
    assert asked.status_code == 200 and len(asked.json()["questions"]) == 1
    graded = client.post("/api/quiz/submit", headers=owner, json={"question_id": ids["question"], "student_answer": "B"})
    assert graded.status_code == 200 and graded.json()["is_correct"] is True


def test_deleting_and_reviewing_other_peoples_things_was_already_refused(students):
    """The routes that checked the owner before this change still do (a regression guard)."""
    owner, other, ids = students
    assert client.delete(f"/api/documents/{ids['document']}", headers=other).status_code == 404
    assert client.get(f"/api/mock-exam/{ids['topic']}", headers=other).status_code == 404
    assert client.post(f"/api/flashcards/{ids['topic']}/review", headers=other, json={"knew": True}).status_code == 404
    assert client.get(f"/api/topics/{ids['topic']}", headers=owner).status_code == 200   # and the owner's file is still there
