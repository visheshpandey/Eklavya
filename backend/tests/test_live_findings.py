"""Faults found by testing the live site: a short mock exam, a lost hand-in, a mistake cleared by the wrong answer, too many topics."""
import conftest  # noqa: F401  (isolated DB before the app is imported)
import time

from app import db
from app.agents import document_intelligence, evaluation, mock_exam, papers
from app.ai import gemini
from app.domain import marking
from tests.test_fresh_questions import FakeGemini, _question, student  # noqa: F401


def _second_topic(user_id, topic):
    doc = db.one("SELECT document_id FROM topics WHERE id = ?", (topic,))["document_id"]
    return db.execute("INSERT INTO topics (document_id, topic_name) VALUES (?, ?)", (doc, "Keys"))


def test_five_questions_from_two_topics(student, monkeypatch):
    user_id, topic = student
    _second_topic(user_id, topic)
    FakeGemini(monkeypatch)
    exam = mock_exam.start(user_id, count=5, minutes=5)
    assert exam["total"] == exam["requested"] == 5
    assert len({q["question_id"] for q in exam["questions"]}) == 5


def test_an_exam_starts_without_waiting_for_a_slow_model_and_says_it_is_short(student, monkeypatch):
    user_id, topic = student
    _question(topic, "stored one"), _question(topic, "stored two")
    monkeypatch.setattr(mock_exam, "TOP_UP_SECONDS", 0.2)
    monkeypatch.setattr(mock_exam.quiz, "top_up", lambda *a: time.sleep(1.5))
    began = time.monotonic()
    exam = mock_exam.start(user_id, count=5, minutes=5)
    assert time.monotonic() - began < 1.2 and exam["total"] == 2 and exam["requested"] == 5


def test_the_score_is_saved_even_when_recording_mastery_fails(student, monkeypatch):
    user_id, topic = student
    _question(topic, "one"), _question(topic, "two"), _question(topic, "three")
    monkeypatch.setattr(mock_exam.quiz, "top_up", lambda *a: False)
    exam = mock_exam.start(user_id, count=3, minutes=5)

    def broken(*a, **k):
        raise RuntimeError("database went away")
    monkeypatch.setattr(evaluation, "grade", broken)
    answers = {"1": "A", "2": "A", "3": "B"}
    report = mock_exam.submit(user_id, exam["exam_id"], answers)
    assert (report["correct"], report["answered"], report["finished"]) == (2, 3, True)
    assert mock_exam.submit(user_id, exam["exam_id"], {})["correct"] == 2   # handing in again changes nothing


def test_an_unrelated_right_answer_does_not_clear_a_mistake(student, monkeypatch):
    user_id, topic = student
    wrong, *others = (_question(topic, f"q{i}") for i in range(4))
    monkeypatch.setattr(gemini, "call_llm_json", lambda *a, **k: {"success": True, "data": {"label": "definition_mixup", "misconception_text": "x"}})
    open_now = lambda: db.one("SELECT COUNT(*) AS n FROM misconceptions WHERE user_id = ? AND resolved = 0", (user_id,))["n"]   # noqa: E731
    evaluation.grade(user_id, wrong, "B", confidence=0.6)
    assert evaluation.grade(user_id, others[0], "A", confidence=0.6)["misconceptions_resolved"] == 0 and open_now() == 1
    evaluation.grade(user_id, others[1], "A", confidence=0.6)
    assert open_now() == 1
    assert evaluation.grade(user_id, others[2], "A", confidence=0.6)["misconceptions_resolved"] == 1 and open_now() == 0
    evaluation.grade(user_id, wrong, "B", confidence=0.6)
    assert evaluation.grade(user_id, wrong, "A", confidence=0.6)["misconceptions_resolved"] == 1


def _topics_asked_for(monkeypatch, text):
    seen = []

    def fake(system, prompt, *a, **k):
        seen.append(prompt)
        return {"success": True, "data": {"topics": [f"Topic {i}" for i in range(20)]}}
    monkeypatch.setattr(gemini, "call_llm_json", fake)
    return len(document_intelligence._llm_topics(text)), seen[0]


def test_two_paragraphs_are_not_twenty_topics(monkeypatch):
    notes = ("TCP is a connection oriented protocol that opens a connection with a three way handshake before any data moves. It numbers "
             "every byte it sends and sends again whatever the receiver did not acknowledge in time.\n\nUDP is connectionless and sends each "
             "datagram on its own, with no promise that it arrives or that datagrams arrive in order, so it suits live voice and video.")
    count, prompt = _topics_asked_for(monkeypatch, notes)
    assert count == 2 and "keep EVERY listed topic" not in prompt


def test_a_syllabus_keeps_every_item(monkeypatch):
    count, prompt = _topics_asked_for(monkeypatch, "Unit 1: Paging, Deadlock, Semaphores, Threads\nUnit 2: FCFS, SJF, Round Robin")
    assert count == 20 and "keep EVERY listed topic" in prompt


def test_a_question_is_filed_under_the_closest_topic():
    topics = [{"id": 1, "topic_name": "TCP Applications"}, {"id": 2, "topic_name": "TCP and UDP"}]
    assert papers.match_topic("TCP", topics, "Differentiate TCP and UDP.")["id"] == 2
    assert papers.match_topic("Paging", topics, "What is paging?") is None


def test_a_long_quote_is_cut_between_words():
    cut = marking.clip("the sliding window controls how much can be sent " * 10, 60)
    assert len(cut) <= 60 and cut.endswith("\u2026") and cut[:-1].split()[-1] in "the sliding window controls how much can be sent".split()
