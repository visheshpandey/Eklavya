"""Eklavya fits any field: the course gives the field, the field reaches the prompts, marks go from 1 to 20."""
import pytest
from fastapi.testclient import TestClient

from app import accounts, db
from app.agents import papers, quiz, written
from app.ai import gemini
from app.domain import board, misconceptions, wellbeing
from app.domain.fields import FIELDS, guess_field
from app.main import app
from app.services import learner

client = TestClient(app)


@pytest.mark.parametrize("course, field", [("MBBS", "medicine"), ("BSc Nursing", "medicine"), ("BA LLB", "law"), ("B.Com", "commerce"),
                                           ("B.Tech CSE", "engineering"), ("BSc Physics", "science"), ("BA History", "arts"),
                                           ("UPSC preparation", "government"), ("Class 12", None), ("", None)])
def test_the_field_is_read_from_the_course(course, field):
    assert guess_field(course) == field


def guest():
    token = client.post("/api/guest").json()["token"]
    headers = {"Authorization": f"Bearer {token}"}
    return headers, client.get("/api/auth/me", headers=headers).json()["id"]


def test_an_unknown_student_adds_nothing_and_a_known_one_is_described():
    headers, user_id = guest()
    assert learner.describe(user_id) == "" and learner.exam_style(user_id) == ""
    client.put("/api/profile", json={"course": "MBBS", "semester": "2", "likes": "cricket"}, headers=headers)
    line = learner.describe(user_id)
    assert "MBBS" in line and "medicine" in line and "cricket" in line
    assert FIELDS["medicine"]["style"] in learner.exam_style(user_id)
    client.put("/api/profile", json={"course": "MBBS", "field": "law"}, headers=headers)
    assert learner.field_of(user_id) == "law" and "cricket" in learner.describe(user_id)


def test_the_field_reaches_the_question_prompt(monkeypatch):
    headers, user_id = guest()
    client.put("/api/profile", json={"course": "LLB"}, headers=headers)
    doc = db.execute("INSERT INTO documents (user_id, file_name) VALUES (?, 'law.txt')", (user_id,))
    topic = db.execute("INSERT INTO topics (document_id, topic_name) VALUES (?, 'Article 21')", (doc,))
    seen = []

    def fake(system, prompt, *a, **k):
        seen.append(prompt)
        return {"questions": [{"question": "q", "options": ["A. a", "B. b", "C. c", "D. d"], "correct": "A"}]}
    monkeypatch.setattr(quiz, "llm_json", fake)
    quiz._generate_with_llm(topic, 1, "Medium")
    assert "LLB" in seen[0] and FIELDS["law"]["style"] in seen[0]


def test_signing_up_keeps_what_the_guest_said_about_their_course():
    headers, user_id = guest()
    client.put("/api/profile", json={"course": "BCom", "semester": "3", "likes": "music"}, headers=headers)
    account = db.execute("INSERT INTO users (name, email) VALUES ('A', 'fields-adopt@example.com')")
    accounts.adopt_guest(user_id, account)
    row = db.one("SELECT course, semester, likes FROM users WHERE id = ?", (account,))
    assert (row["course"], row["semester"], row["likes"]) == ("BCom", "3", "music")


def test_old_mistake_names_still_mean_something():
    assert misconceptions.normalize("definition_mixup") == "mixed_terms"
    assert misconceptions.normalize("formula_inversion") == "reversed_relation"
    assert misconceptions.normalize("nonsense") == "guess_or_unknown"


def test_the_pattern_of_the_newest_paper_is_counted():
    headers, user_id = guest()
    subject = db.execute("INSERT INTO subjects (user_id, name) VALUES (?, 'Law')", (user_id,))
    assert papers.pattern(user_id, subject) == []
    for marks_list in ((2, 2), (4, 12, 12)):
        paper = db.execute("INSERT INTO papers (user_id, subject_id, title) VALUES (?, ?, 'p')", (user_id, subject))
        for marks in marks_list:
            db.execute("INSERT INTO written_questions (user_id, paper_id, subject_id, question, marks, source) VALUES (?, ?, ?, 'q', ?, 'paper')",
                       (user_id, paper, subject, marks))
    assert papers.pattern(user_id, subject) == [[1, 4], [2, 12]]
    assert 12 in written.MARKS_ALLOWED


@pytest.mark.parametrize("text", ["I want to die", "i dont want to live", "I'm feeling suicidal", "mujhe mar jana hai", "jeene ka mann nahi karta",
                                  "main suicide kar lunga", "मैं जीना नहीं चाहती"])
def test_words_about_ending_ones_life_are_noticed(text):
    assert wellbeing.at_risk(text)


@pytest.mark.parametrize("text", ["Why was suicide decriminalised in India?", "Explain suicide risk assessment in psychiatry", "The cell will die",
                                  "Explain the Mental Healthcare Act on suicide", "kill the process in Linux", "आत्महत्या पर कानून क्या है"])
def test_a_course_question_is_not(text):
    assert not wellbeing.at_risk(text)


def test_ask_shows_help_and_keeps_nothing():
    headers, user_id = guest()
    out = client.post("/api/tutor/ask", json={"question": "I want to die", "language": "english"}, headers=headers).json()
    assert out["care"]["helplines"][0]["number"] == "14416"
    assert not db.one("SELECT id FROM doubts WHERE user_id = ?", (user_id,))


def test_ask_works_without_notes_and_gives_a_hint_for_an_exercise(monkeypatch):
    headers, _ = guest()
    monkeypatch.setattr(gemini, "call_llm_json", lambda *a, **k: {"success": True, "data": {
        "answer": "12", "follow_up_question": "Why?", "hint": "Add them first"}})
    out = client.post("/api/tutor/ask", json={"question": "Solve 4 x 3", "language": "english"}, headers=headers).json()
    assert out["general"] and out["grounded"] is False and out["hint"] == "Add them first"


def test_a_photo_of_a_doubt_is_read_and_answered(monkeypatch):
    headers, _ = guest()
    monkeypatch.setattr(gemini, "read_image", lambda data, mime: "What is GST?")
    monkeypatch.setattr(gemini, "call_llm_json", lambda *a, **k: {"success": True, "data": {"answer": "A tax.", "follow_up_question": "Who pays it?"}})
    out = client.post("/api/tutor/ask-photo", files={"file": ("q.jpg", b"x", "image/jpeg")}, data={"language": "english"}, headers=headers).json()
    assert out["asked"] == "What is GST?" and out["answer"] == "A tax."


def test_the_new_boards():
    assert board.clean_board({"kind": "flow", "title": "t", "items": ["a", "b"]})["items"] == ["a", "b"]
    assert board.clean_board({"kind": "timeline", "title": "t", "rows": ["1857 | Revolt"]})["rows"] == [["1857", "Revolt"]]
    graph = board.clean_board({"kind": "graph", "title": "t", "headers": ["x", "y"], "rows": ["1 | 2", "2 | 4", "3 | many"]})
    assert graph["points"] == [["1", 2.0], ["2", 4.0]]
    with pytest.raises(ValueError):
        board.clean_board({"kind": "graph", "title": "t", "rows": ["1 | 2"]})
