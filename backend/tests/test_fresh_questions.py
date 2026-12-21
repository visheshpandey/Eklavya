"""A second test on the same topic brings new questions: never seen first, then answered wrong, then the oldest solved."""
import conftest  # noqa: F401  (isolated DB before the app is imported)
import pytest

from app import accounts, auth, db
from app.agents import evaluation, mock_exam, quiz
from app.ai import gemini
from app.domain.mastery import update_mastery
from main import app  # noqa: F401
from tests.test_live import client

OPTIONS = ["A. one", "B. two", "C. three", "D. four"]


@pytest.fixture()
def student():
    token = client.post("/api/guest").json()["token"]
    user_id = auth.read_token(token)
    doc = db.execute("INSERT INTO documents (user_id, file_name) VALUES (?, ?)", (user_id, "fresh.pdf"))
    topic = db.execute("INSERT INTO topics (document_id, topic_name) VALUES (?, ?)", (doc, "Joins"))
    db.execute("INSERT INTO chunks (document_id, topic_id, heading, text) VALUES (?, ?, ?, ?)", (doc, topic, "Joins", "A join combines rows of two tables."))
    yield user_id, topic
    accounts.erase_user(user_id)


def _question(topic, text):
    return db.execute(
        "INSERT INTO quiz_questions (topic_id, question, options, correct, explanation, misconceptions) VALUES (?, ?, ?, ?, ?, ?)",
        (topic, text, db.dumps(OPTIONS), "A", "because", db.dumps({})))


def _answer(user_id, topic, question, correct, when):
    db.execute("INSERT INTO quiz_attempts (user_id, topic_id, question_id, question, student_answer, is_correct, answered_at) "
               "VALUES (?, ?, ?, 'q', 'A', ?, ?)", (user_id, topic, question, int(correct), when))


class FakeGemini:
    """Writes brand-new questions and remembers every prompt it was shown."""
    def __init__(self, monkeypatch):
        self.prompts, self.written = [], 0
        monkeypatch.setattr(gemini, "call_llm_json", self)

    def __call__(self, system, prompt, *args, **kwargs):
        self.prompts.append(prompt)
        count = int(prompt.split("Write exactly ")[1].split()[0])
        items = []
        for _ in range(count):
            self.written += 1
            items.append({"question": f"New question {self.written}?", "options": OPTIONS, "correct": "A", "explanation": "x",
                          "misconceptions": {letter: {"label": "definition_mixup", "text": "wrong belief"} for letter in "BCD"}})
        return {"success": True, "data": {"questions": items}}


def test_never_seen_first_then_wrong_then_the_oldest_solved(student):
    user_id, topic = student
    solved_long_ago, solved_recently, wrong, unseen = (_question(topic, f"q{i}") for i in range(4))
    _answer(user_id, topic, solved_recently, True, "2026-12-20 10:00:00")
    _answer(user_id, topic, solved_long_ago, True, "2026-12-01 10:00:00")
    _answer(user_id, topic, wrong, False, "2026-12-19 10:00:00")
    rows, unseen_ids = quiz.ranked(user_id, topic)
    assert [q["id"] for q in rows] == [unseen, wrong, solved_long_ago, solved_recently]
    assert unseen_ids == {unseen}


def test_the_latest_answer_decides_whether_a_question_counts_as_wrong(student):
    user_id, topic = student
    a = _question(topic, "a")
    _answer(user_id, topic, a, False, "2026-12-01 10:00:00")
    _answer(user_id, topic, a, True, "2026-12-02 10:00:00")
    b = _question(topic, "b")
    _answer(user_id, topic, b, True, "2026-12-01 10:00:00")
    _answer(user_id, topic, b, False, "2026-12-02 10:00:00")
    assert [q["id"] for q in quiz.ranked(user_id, topic)[0]] == [b, a]


def test_four_quizzes_in_a_row_repeat_no_question(student, monkeypatch):
    user_id, topic = student
    gemini_fake = FakeGemini(monkeypatch)
    seen = []
    for round_number in range(4):
        questions = quiz.generate(user_id, topic, count=3)
        ids = [q["question_id"] for q in questions]
        assert len(ids) == 3 and not set(ids) & set(seen), f"round {round_number} repeated a question"
        seen += ids
        for question_id in ids:                      # the student answers all of them
            _answer(user_id, topic, question_id, True, f"2026-12-0{round_number + 1} 10:00:00")
    assert gemini_fake.written == 12


def test_gemini_is_not_asked_while_enough_new_questions_exist(student, monkeypatch):
    user_id, topic = student
    fake = FakeGemini(monkeypatch)
    for i in range(5):
        _question(topic, f"stored {i}")
    assert len(quiz.generate(user_id, topic, count=5)) == 5
    assert fake.prompts == []


def test_gemini_is_shown_the_questions_that_already_exist(student, monkeypatch):
    user_id, topic = student
    fake = FakeGemini(monkeypatch)
    _question(topic, "What does a left outer join keep?")
    quiz.generate(user_id, topic, count=2)
    assert "What does a left outer join keep?" in fake.prompts[0]


def test_when_gemini_is_down_old_questions_are_still_served(student, monkeypatch):
    user_id, topic = student
    old = [_question(topic, f"old {i}") for i in range(2)]
    for q in old:
        _answer(user_id, topic, q, True, "2026-12-01 10:00:00")
    monkeypatch.setattr(gemini, "call_llm_json", lambda *a, **k: {"success": False, "error": "down"})
    assert {q["question_id"] for q in quiz.generate(user_id, topic, count=5)} == set(old)
    assert quiz.next_question(user_id, topic)["question_id"] in old


def test_a_topic_with_no_questions_and_no_gemini_is_a_clear_error(student, monkeypatch):
    user_id, topic = student
    monkeypatch.setattr(gemini, "call_llm_json", lambda *a, **k: {"success": False, "error": "down"})
    with pytest.raises(Exception, match="no usable questions|busy|try"):
        quiz.generate(user_id, topic, count=3)


def test_the_voice_test_gets_new_questions_when_the_unseen_ones_run_out(student, monkeypatch):
    user_id, topic = student
    FakeGemini(monkeypatch)
    first = _question(topic, "first")
    _answer(user_id, topic, first, True, "2026-12-01 10:00:00")
    asked = quiz.next_question(user_id, topic)
    assert asked["question_id"] != first and asked["question"].startswith("New question")


def test_a_right_answer_to_a_question_already_solved_moves_mastery_only_a_little(student):
    user_id, topic = student
    fresh, repeated = _question(topic, "fresh"), _question(topic, "repeated")
    _answer(user_id, topic, repeated, True, "2026-12-01 10:00:00")
    db.execute("INSERT INTO learner_mastery (user_id, topic_id, mastery_score) VALUES (?, ?, 40)", (user_id, topic))
    gain_new = evaluation.grade(user_id, fresh, "A", confidence=0.5)["mastery_after"] - 40
    db.execute("UPDATE learner_mastery SET mastery_score = 40 WHERE user_id = ? AND topic_id = ?", (user_id, topic))
    gain_repeat = evaluation.grade(user_id, repeated, "A", confidence=0.5)["mastery_after"] - 40
    assert gain_new == pytest.approx(update_mastery(40, True) - 40, abs=0.1)
    assert 0 < gain_repeat < gain_new / 3


def test_a_wrong_answer_to_a_question_solved_before_still_costs_the_full_amount(student):
    user_id, topic = student
    q = db.execute("INSERT INTO quiz_questions (topic_id, question, options, correct, explanation, misconceptions) VALUES (?, 'q', ?, 'A', 'e', ?)",
                   (topic, db.dumps(OPTIONS), db.dumps({"B": {"label": "definition_mixup", "text": "wrong"}})))
    _answer(user_id, topic, q, True, "2026-12-01 10:00:00")
    db.execute("INSERT INTO learner_mastery (user_id, topic_id, mastery_score) VALUES (?, ?, 60)", (user_id, topic))
    assert evaluation.grade(user_id, q, "B", confidence=1.0)["mastery_after"] == 50.0


def test_the_mock_exam_takes_unseen_questions_first(student, monkeypatch):
    user_id, topic = student
    FakeGemini(monkeypatch)
    old = [_question(topic, f"old {i}") for i in range(3)]
    for q in old:
        _answer(user_id, topic, q, True, "2026-12-01 10:00:00")
    new = [_question(topic, f"new {i}") for i in range(2)]
    exam = mock_exam.start(user_id, count=2, minutes=5)
    assert {q["question_id"] for q in exam["questions"]} == set(new)
