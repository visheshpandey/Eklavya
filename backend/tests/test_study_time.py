"""The study record: each minute counted once on the student's own day, the phone's queue saved once, time the app counts by
itself, hours kept when notes are deleted, the streak, the diary, the weekly report and friends' hours."""
import asyncio
import itertools
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import conftest  # noqa: F401  (isolated DB before the app is imported)
import pytest

from app import accounts, db
from app.agents import evaluation, flashcards, mock_exam, written
from app.ai import live
from app.domain import study_time as calc
from app.errors import BadRequestError, NotFoundError
from app.services import challenges, documents, groups, progress_data, student_context, study_time, subjects
from main import app  # noqa: F401
from tests.test_live import client

INDIA = ZoneInfo("Asia/Kolkata")
NOW = datetime(2026, 12, 16, 9, 0, tzinfo=timezone.utc)   # a Wednesday, 14:30 in India
TODAY = date(2026, 12, 16)
_numbers = itertools.count(1)


@pytest.fixture
def clock(monkeypatch):
    monkeypatch.setattr(study_time, "utcnow", lambda: NOW)
    monkeypatch.setattr(study_time, "local_today", lambda: TODAY)


@pytest.fixture
def make():
    """make() -> (user_id, headers) of a new account, erased afterwards."""
    ids = []

    def _make():
        res = client.post("/api/auth/signup", json={"name": "Asha", "email": f"study{next(_numbers)}@example.test", "password": "longenough1"}).json()
        ids.append(res["user"]["id"])
        return res["user"]["id"], {"Authorization": f"Bearer {res['token']}"}

    yield _make
    for user_id in ids:
        if db.one("SELECT id FROM users WHERE id = ?", (user_id,)):
            accounts.erase_user(user_id)


def notes(user_id, subject="DBMS", topic="Normal forms"):
    """A subject with one file and one topic: (subject_id, topic_id, document_id)."""
    sid = subjects.new_subject(user_id, subject)
    doc = db.execute("INSERT INTO documents (user_id, file_name, subject_id) VALUES (?, 'n.txt', ?)", (user_id, sid))
    return sid, db.execute("INSERT INTO topics (document_id, topic_name) VALUES (?, ?)", (doc, topic)), doc


def question(topic_id):
    return db.execute("INSERT INTO quiz_questions (topic_id, question, options, correct, explanation, misconceptions) VALUES (?, 'Q?', ?, 'B', 'e', '{}')",
                      (topic_id, db.dumps(["A. one", "B. two", "C. three", "D. four"])))


def rows(user_id):
    return db.query("SELECT * FROM study_times WHERE user_id = ? ORDER BY id", (user_id,))


def stretch(ident, start, minutes, **extra):
    return {"id": ident, "start": start.isoformat(), "end": (start + timedelta(minutes=minutes)).isoformat(), **extra}


def send(headers, *stretches, now=NOW, **extra):
    return client.post("/api/study-time", headers=headers, json={"now": now.isoformat(), "stretches": list(stretches), **extra})


def at(day, hour, minute=0):
    """A time on the student's clock, as UTC."""
    return datetime(day.year, day.month, day.day, hour, minute, tzinfo=INDIA).astimezone(timezone.utc)


# ---------------------------------------------------------------- the pure sums
def row(start, minutes, kind="timer", subject=None):
    return {"start": start, "end": start + timedelta(minutes=minutes), "kind": kind, "subject_id": subject, "topic_id": None}


def test_a_stretch_over_midnight_is_split_at_the_students_midnight():
    days = calc.by_day([row(at(TODAY - timedelta(days=1), 23, 30), 60)], INDIA)
    assert {d: calc.minutes(calc.seconds(p)) for d, p in days.items()} == {TODAY - timedelta(days=1): 30, TODAY: 30}


def test_time_the_timer_and_a_lesson_share_is_counted_once_and_goes_to_the_subject():
    pieces = calc.by_day([row(at(TODAY, 10), 30, "timer", subject=7), row(at(TODAY, 10, 20), 30, "voice")], INDIA)[TODAY]
    assert calc.minutes(calc.seconds(pieces)) == 50
    assert {s: calc.minutes(v) for s, v in calc.per_subject(pieces).items()} == {7: 30, None: 20}


def test_time_added_by_hand_is_added_as_it_is():
    pieces = calc.by_day([row(at(TODAY, 10), 30), row(at(TODAY, 10), 45, "manual")], INDIA)[TODAY]
    assert calc.minutes(calc.seconds(pieces)) == 75


def test_the_change_of_a_topic_is_from_before_the_first_answer_to_after_the_last():
    evidence = [{"topic_id": 1, "before": 60, "after": 70, "at": "2026-12-15 10:00:00"},
                {"topic_id": 1, "before": 50, "after": 60, "at": "2026-12-14 10:00:00"},
                {"topic_id": 2, "before": None, "after": None, "at": "2026-12-14 10:00:00"}]
    assert calc.change_by_topic(evidence) == {1: (50, 70)}


# ---------------------------------------------------------------- the phone's queue
def test_stretches_are_saved_once_and_show_on_today_and_this_week(clock, make):
    user_id, headers = make()
    sid, topic, _ = notes(user_id)
    first = stretch("a1", at(TODAY, 9), 50, topic_id=topic)
    assert send(headers, first).json() == {"saved": ["a1"], "refused": []}
    assert send(headers, first, stretch("a2", at(TODAY - timedelta(days=2), 9), 20)).json()["saved"] == ["a1", "a2"]
    assert [(r["kind"], r["topic_id"], r["subject_id"]) for r in rows(user_id)] == [("timer", topic, sid), ("timer", None, None)]
    out = client.get("/api/study-time", headers=headers).json()
    assert out["goal_minutes"] == 60 and out["today"] == {"minutes": 50, "subjects": [{"subject_id": sid, "name": "DBMS", "minutes": 50}]}
    assert [d["minutes"] for d in out["week"]["days"]] == [20, 0, 50, 0, 0, 0, 0] and out["week"]["minutes"] == 70


def test_the_same_days_of_last_week_are_compared(clock, make):
    _, headers = make()
    send(headers, stretch("w1", at(TODAY - timedelta(days=7), 9), 40), stretch("w2", at(TODAY - timedelta(days=4), 9), 25))
    out = client.get("/api/study-time", headers=headers).json()
    assert out["week"]["last_week_minutes"] == 40 and out["last_week_total"] == 65   # Saturday is after "this day" last week


def test_a_wrong_phone_clock_is_put_right(clock, make):
    user_id, headers = make()
    wrong = NOW + timedelta(hours=3)
    send(headers, stretch("s1", wrong - timedelta(minutes=30), 25), now=wrong)
    assert rows(user_id)[0]["started_at"] == study_time.stamp(NOW - timedelta(minutes=30))


def test_times_that_cannot_be_right_are_refused(clock, make):
    user_id, headers = make()
    out = send(headers, stretch("f", NOW + timedelta(hours=1), 10), stretch("old", NOW - timedelta(days=90), 10),
               {"id": "bad", "start": "yesterday", "end": "today"}, stretch("tiny", NOW - timedelta(minutes=5), 0)).json()
    assert out["refused"] == ["f", "old", "bad", "tiny"] and rows(user_id) == []


def test_another_students_topic_is_not_linked_but_the_time_stays(clock, make):
    other, _ = make()
    _, their_topic, _ = notes(other)
    user_id, headers = make()
    send(headers, stretch("x", at(TODAY, 9), 10, topic_id=their_topic, subject_id=999999))
    assert [(r["topic_id"], r["subject_id"]) for r in rows(user_id)] == [(None, None)]


def test_the_daily_target_is_the_students_own(clock, make):
    _, headers = make()
    assert client.put("/api/study-time/goal", headers=headers, json={"minutes": 150}).json()["goal_minutes"] == 150
    assert client.put("/api/study-time/goal", headers=headers, json={"minutes": 5}).status_code == 422


# ---------------------------------------------------------------- what the app counts by itself
def test_answers_close_together_are_one_stretch_of_test_time(monkeypatch, make):
    user_id, _ = make()
    sid, topic, _ = notes(user_id)
    moment = {"now": NOW}
    monkeypatch.setattr(study_time, "utcnow", lambda: moment["now"])
    evaluation.grade(user_id, question(topic), "B")
    moment["now"] = NOW + timedelta(minutes=2)
    evaluation.grade(user_id, question(topic), "B")
    moment["now"] = NOW + timedelta(minutes=30)   # a new sitting
    evaluation.grade(user_id, question(topic), "B")
    got = [(r["kind"], r["subject_id"], r["started_at"], r["ended_at"]) for r in rows(user_id)]
    assert got == [("test", sid, study_time.stamp(NOW - timedelta(seconds=45)), study_time.stamp(NOW + timedelta(minutes=2))),
                   ("test", sid, study_time.stamp(NOW + timedelta(minutes=30, seconds=-45)), study_time.stamp(NOW + timedelta(minutes=30)))]


def test_card_ratings_written_answers_challenges_and_voice_calls_count(monkeypatch, make):
    user_id, _ = make()
    sid, topic, _ = notes(user_id)
    card = db.execute("INSERT INTO flashcards (user_id, topic_id, front, back, source) VALUES (?, ?, 'f', 'b', 'notes')", (user_id, topic))
    flashcards.review(user_id, card, True, date(2026, 12, 16))

    monkeypatch.setattr(written, "llm_json", lambda *a, **k: {"covered": []})
    made = db.execute("INSERT INTO written_questions (user_id, topic_id, subject_id, question, marks, points, model_answer, source) "
                      "VALUES (?, ?, ?, 'Explain 2NF.', 5, ?, 'm', 'notes')",
                      (user_id, topic, sid, db.dumps([{"id": 1, "text": "no partial dependency", "marks": 5}])))
    written.mark(user_id, made, "It removes partial dependency of a part of the key.", seconds=240)

    other, _ = make()
    code = "ABC234"
    db.execute("INSERT INTO challenges (code, user_id, topic, questions) VALUES (?, ?, 't', ?)",
               (code, other, db.dumps([{"question": "q", "options": ["A. x", "B. y"], "correct": "A"}])))
    challenges.play(user_id, code, {"1": "A"}, 100)

    session = db.execute("INSERT INTO voice_sessions (user_id, started_at, ended_at, turns, topic_id) VALUES (?, ?, ?, 4, ?)",
                         (user_id, "2026-12-01 10:00:00", "2026-12-01 10:12:00", topic))
    silent = db.execute("INSERT INTO voice_sessions (user_id, started_at, ended_at, turns) VALUES (?, ?, ?, 0)",
                        (user_id, "2026-12-02 10:00:00", "2026-12-02 10:12:00"))
    for one in (session, session, silent):
        study_time.add_voice(user_id, one)

    got = {r["kind"]: (study_time.parse(r["ended_at"]) - study_time.parse(r["started_at"])).total_seconds() for r in rows(user_id)}
    assert got == {"cards": 45, "written": 240, "challenge": 100, "voice": 720}
    assert len(rows(user_id)) == 4   # the call that was added twice is saved once; a call with no turns is not


def test_a_finished_mock_exam_counts_its_sitting_once(monkeypatch, make):
    user_id, _ = make()
    sid, topic, _ = notes(user_id)
    started = study_time.utcnow() - timedelta(minutes=8)
    exam = db.execute("INSERT INTO mock_exams (user_id, minutes, total, started_at) VALUES (?, 10, 1, ?)", (user_id, study_time.stamp(started)))
    db.execute("INSERT INTO mock_exam_items (exam_id, position, question_id, topic_id, topic, question, correct) VALUES (?, 1, ?, ?, 't', 'q', 'B')",
               (exam, question(topic), topic))
    mock_exam.submit(user_id, exam, {"1": "B"})
    (one,) = rows(user_id)
    assert one["kind"] == "mock" and one["subject_id"] == sid
    assert 470 <= (study_time.parse(one["ended_at"]) - study_time.parse(one["started_at"])).total_seconds() <= 500


# ---------------------------------------------------------------- the record outlives the notes
def test_deleting_notes_keeps_the_hours(clock, make):
    user_id, headers = make()
    sid, topic, doc = notes(user_id)
    send(headers, stretch("k", at(TODAY, 9), 30, topic_id=topic))
    documents.delete_document(user_id, doc)
    assert [(r["topic_id"], r["subject_id"]) for r in rows(user_id)] == [(None, None)]
    assert client.get("/api/study-time", headers=headers).json()["today"]["minutes"] == 30


def test_erasing_the_account_removes_the_record(make):
    user_id, _ = make()
    study_time.add(user_id, "timer", NOW, NOW + timedelta(minutes=5))
    accounts.erase_user(user_id)
    assert rows(user_id) == []


def test_a_guests_hours_and_target_come_along_on_signing_up(clock):
    token = client.post("/api/guest").json()["token"]
    headers = {"Authorization": f"Bearer {token}"}
    send(headers, stretch("g", at(TODAY, 9), 30))
    client.put("/api/study-time/goal", headers=headers, json={"minutes": 200})
    res = client.post("/api/auth/signup", headers=headers, json={"name": "G", "email": f"study{next(_numbers)}@example.test", "password": "longenough1"}).json()
    try:
        account = {"Authorization": f"Bearer {res['token']}"}
        out = client.get("/api/study-time", headers=account).json()
        assert out["today"]["minutes"] == 30 and out["goal_minutes"] == 200
    finally:
        accounts.erase_user(res["user"]["id"])


# ---------------------------------------------------------------- the streak
def test_fifteen_minutes_of_study_keeps_the_streak_and_ten_do_not(make):
    user_id, _ = make()
    study_time.add(user_id, "timer", at(date(2026, 12, 10), 9), at(date(2026, 12, 10), 9, 10))
    study_time.add(user_id, "timer", at(date(2026, 12, 11), 9), at(date(2026, 12, 11), 9, 16))
    assert progress_data.active_days(user_id) == {date(2026, 12, 11)}


def test_a_written_answer_keeps_the_streak(make):
    user_id, _ = make()
    db.execute("INSERT INTO written_attempts (user_id, answer, score, max_marks, created_at) VALUES (?, 'a', 1, 2, '2026-12-09 05:00:00')", (user_id,))
    assert date(2026, 12, 9) in progress_data.active_days(user_id)


# ---------------------------------------------------------------- the diary and the report
def test_time_added_by_hand_can_be_corrected_and_deleted(clock, make):
    user_id, headers = make()
    day = (TODAY - timedelta(days=3)).isoformat()
    assert client.post("/api/study-time/by-hand", headers=headers, json={"day": day, "minutes": 40}).status_code == 200
    (entry,) = client.get(f"/api/study-time/day?day={day}", headers=headers).json()["entries"]
    assert entry["kind"] == "manual" and entry["minutes"] == 40 and entry["can_change"]
    assert client.put(f"/api/study-time/{entry['id']}", headers=headers, json={"minutes": 25}).status_code == 200
    assert client.get("/api/study-time/month?month=2026-12", headers=headers).json()["days"] == {day: 25}
    _, other = make()
    assert client.delete(f"/api/study-time/{entry['id']}", headers=other).status_code == 404
    assert client.delete(f"/api/study-time/{entry['id']}", headers=headers).status_code == 200
    assert rows(user_id) == []


def test_only_timer_and_hand_entries_can_be_changed(make):
    user_id, headers = make()
    entry = study_time.add(user_id, "voice", NOW, NOW + timedelta(minutes=5))
    assert client.put(f"/api/study-time/{entry}", headers=headers, json={"minutes": 60}).status_code == 400


def test_time_cannot_be_added_to_the_future_or_long_ago(clock, make):
    _, headers = make()
    for day in (TODAY + timedelta(days=1), TODAY - timedelta(days=90)):
        assert client.post("/api/study-time/by-hand", headers=headers, json={"day": day.isoformat(), "minutes": 10}).status_code == 400
    for _ in range(2):
        client.post("/api/study-time/by-hand", headers=headers, json={"day": TODAY.isoformat(), "minutes": 700})
    assert client.post("/api/study-time/by-hand", headers=headers, json={"day": TODAY.isoformat(), "minutes": 100}).status_code == 400


def test_the_week_report_puts_hours_next_to_what_improved(clock, make):
    user_id, headers = make()
    dbms, forms, _ = notes(user_id, "DBMS", "Normal forms")
    maths, _, _ = notes(user_id, "Maths", "Matrices")
    last = TODAY - timedelta(days=7)
    send(headers, stretch("r1", at(last, 9), 120, topic_id=forms), stretch("r2", at(last + timedelta(days=1), 9), 180, subject_id=maths))
    db.execute("INSERT INTO quiz_attempts (user_id, topic_id, question, student_answer, is_correct, mastery_before, mastery_after, answered_at) "
               "VALUES (?, ?, 'q', 'B', 1, 40, 52, ?)", (user_id, forms, study_time.stamp(at(last, 11))))
    db.execute("INSERT INTO misconceptions (user_id, topic_id, misconception_text, label, resolved, resolved_at) VALUES (?, ?, 'mixed up 2NF', 'x', 1, ?)",
               (user_id, forms, study_time.stamp(at(last, 11))))
    out = client.get("/api/study-time/week", headers=headers).json()
    assert (out["from"], out["to"], out["current"]) == ("2026-12-07", "2026-12-13", False)
    assert out["minutes"] == 300 and out["best_day"] == {"date": (last + timedelta(days=1)).isoformat(), "minutes": 180}
    assert [(s["name"], s["minutes"], s["change"]) for s in out["subjects"]] == [("Maths", 180, None), ("DBMS", 120, 12)]
    assert out["improved"] == [{"topic": "Normal forms", "before": 40, "after": 52}]
    assert out["cleared"] == ["mixed up 2NF"] and (out["answers"], out["correct"]) == (1, 1)
    assert client.get("/api/study-time/week?start=2026-12-16", headers=headers).json()["current"] is True


def test_the_tutor_knows_the_hours_and_the_week_talk_gets_both_weeks(clock, make, monkeypatch):
    user_id, headers = make()
    dbms, forms, _ = notes(user_id)
    send(headers, stretch("t", at(TODAY, 9), 90, topic_id=forms))
    monkeypatch.setattr(student_context, "local_today", lambda: TODAY)
    assert "Study time this week: 1 h 30 min (DBMS 1 h 30 min)." in student_context.note(user_id)
    talk = student_context.note(user_id, "free", "week")
    assert "Last week: 0 min of study." in talk and "This week so far: 1 h 30 min of study. DBMS 1 h 30 min (not tested)." in talk
    assert "study week" in live.opening_message("english", "free", None, "week")
    assert "study week" not in live.opening_message("english", "free", None)


def test_a_week_talk_reaches_the_call(monkeypatch, make):
    _, headers = make()
    seen = {}

    class Stop(Exception):
        pass

    async def run(self):
        seen["about"], seen["mode"] = self.about, self.mode
        await self.ws.send_json({"type": "seen"})

    monkeypatch.setattr(live.LiveTutorSession, "run", run)
    token = headers["Authorization"].split()[1]
    with client.websocket_connect(f"/ws/voice?token={token}&about=week&tz=Asia/Kolkata") as ws:
        assert ws.receive_json()["type"] == "seen"
    assert seen == {"about": "week", "mode": "free"}


# ---------------------------------------------------------------- friends
def test_friends_see_hours_only_from_members_who_share_them(clock, make):
    first, first_headers = make()
    second, second_headers = make()
    group = client.post("/api/groups", headers=first_headers, json={"name": "Squad"}).json()
    client.post("/api/groups/join", headers=second_headers, json={"code": group["code"]})
    send(second_headers, stretch("h", at(TODAY, 9), 45), live=True)

    seen = client.get(f"/api/groups/{group['id']}", headers=first_headers).json()
    assert seen["share_hours"] is False and all("week_minutes" not in row for row in seen["leaderboard"])
    on = client.put(f"/api/groups/{group['id']}/share-hours", headers=second_headers, json={"on": True}).json()
    assert on["share_hours"] is True
    theirs = [r for r in client.get(f"/api/groups/{group['id']}", headers=first_headers).json()["leaderboard"] if "week_minutes" in r]
    assert [(r["week_minutes"], r["studying"], r["you"]) for r in theirs] == [(45, True, False)]
    send(second_headers, live=False)
    (row,) = [r for r in groups.leaderboard(group["id"], first) if "studying" in r]
    assert row["studying"] is False and row["week_minutes"] == 45


def test_a_timer_left_running_for_hours_is_no_longer_studying(monkeypatch):
    monkeypatch.setattr(study_time, "utcnow", lambda: NOW)
    assert groups._studying(study_time.stamp(NOW - timedelta(minutes=10)))
    assert not groups._studying(study_time.stamp(NOW - timedelta(hours=4)))
    assert not groups._studying(None)
