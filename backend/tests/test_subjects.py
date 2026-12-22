"""Subjects, units and exam dates: files grouped by subject share topics, each subject has its own exam, the plan follows."""
from datetime import timedelta

import conftest  # noqa: F401  (isolated DB before the app is imported)
import pytest

from app import accounts, auth, db
from app.ai import gemini
from app.domain import retrieval
from app.domain.planner import SESSION_MINUTES, build_multi_plan
from app.services import progress_data, subjects
from main import app  # noqa: F401
from tests.test_live import client

BODY = ("Unit I\n" + "Normal forms: normalization removes redundancy from tables and keeps data consistent. " * 6 +
        "\n\nUnit II\n" + "Transactions: a transaction is a unit of work that is atomic, consistent, isolated and durable. " * 6).encode()


@pytest.fixture()
def student():
    token = client.post("/api/guest").json()["token"]
    yield {"Authorization": f"Bearer {token}"}, auth.read_token(token)
    accounts.erase_user(auth.read_token(token))


@pytest.fixture(autouse=True)
def same_topics(monkeypatch):
    def fake(system, prompt, *args, **kwargs):
        if '"topics"' not in prompt:
            return {"success": False, "error": "not needed"}
        return {"success": True, "data": {"topics": ["Normal forms", "Transactions"]}}
    monkeypatch.setattr(gemini, "call_llm_json", fake)


def upload(headers, name, subject_id=None):
    data = {"subject_id": str(subject_id)} if subject_id else {}
    return client.post("/api/upload-document", files={"file": (name, BODY + name.encode(), "text/plain")}, data=data, headers=headers)


def test_each_file_becomes_its_own_subject_until_grouped(student):
    headers, uid = student
    assert upload(headers, "dbms.txt").status_code == 200
    assert upload(headers, "os.txt").status_code == 200
    view = client.get("/api/subjects", headers=headers).json()
    assert len(view["subjects"]) == 2 and all(len(s["files"]) == 1 for s in view["subjects"])


def test_a_second_file_in_a_subject_joins_its_topics_and_search_covers_both(student):
    headers, uid = student
    first = upload(headers, "dbms-a.txt").json()
    sid = first["subject_id"]
    second = upload(headers, "dbms-b.txt", sid).json()
    assert second["subject_id"] == sid
    view = client.get("/api/subjects", headers=headers).json()["subjects"]
    assert len(view) == 1 and len(view[0]["files"]) == 2 and view[0]["topics_total"] == 2
    docs = [r["id"] for r in db.query("SELECT id FROM documents WHERE user_id = ?", (uid,))]
    both = {c["document_id"] for c in retrieval.chunks_of_document(docs[0])}
    assert both == set(docs) and retrieval.count_chunks(uid, docs[0]) == len(retrieval.chunks_of_document(docs[0]))


def test_deleting_one_file_keeps_topics_the_other_file_also_covers(student):
    headers, uid = student
    sid = upload(headers, "a.txt").json()["subject_id"]
    upload(headers, "b.txt", sid)
    first = db.one("SELECT MIN(id) AS id FROM documents WHERE user_id = ?", (uid,))["id"]
    assert client.delete(f"/api/documents/{first}", headers=headers).status_code == 200
    view = client.get("/api/subjects", headers=headers).json()["subjects"]
    assert len(view) == 1 and len(view[0]["files"]) == 1 and view[0]["topics_total"] >= 1
    survivor = db.one("SELECT id FROM documents WHERE user_id = ?", (uid,))["id"]
    assert all(t["document_id"] == survivor for t in db.query("SELECT document_id FROM topics WHERE document_id IN (SELECT id FROM documents WHERE user_id = ?)", (uid,)))


def test_deleting_the_last_file_removes_the_subject(student):
    headers, uid = student
    upload(headers, "a.txt")
    doc = db.one("SELECT id FROM documents WHERE user_id = ?", (uid,))["id"]
    client.delete(f"/api/documents/{doc}", headers=headers)
    assert client.get("/api/subjects", headers=headers).json()["subjects"] == []


def test_the_exam_date_and_ready_estimate(student):
    headers, uid = student
    sid = upload(headers, "a.txt").json()["subject_id"]
    soon = (progress_data.local_today() + timedelta(days=10)).isoformat()
    assert client.patch(f"/api/subjects/{sid}", json={"exam_date": soon, "name": "DBMS"}, headers=headers).status_code == 200
    subject = client.get("/api/subjects", headers=headers).json()["subjects"][0]
    assert subject["name"] == "DBMS" and subject["exam_date"] == soon and subject["days_left"] == 10
    assert subject["ready"] == 0   # nothing started: not-started topics count as 0
    assert client.patch(f"/api/subjects/{sid}", json={"exam_date": "2999-01-01"}, headers=headers).status_code in (200, 400)


def test_units_come_from_headings_and_topics_can_move_between_them(student):
    headers, uid = student
    sid = upload(headers, "a.txt").json()["subject_id"]
    made = client.post(f"/api/subjects/{sid}/units", json={"name": "Unit 3 Indexing"}, headers=headers)
    assert made.status_code == 200
    unit = next(u for u in client.get("/api/subjects", headers=headers).json()["subjects"][0]["units"] if u["name"] == "Unit 3 Indexing")
    topic = db.one("SELECT id FROM topics WHERE document_id IN (SELECT id FROM documents WHERE user_id = ?) LIMIT 1", (uid,))["id"]
    assert client.put(f"/api/topics/{topic}/unit", json={"unit_id": unit["id"]}, headers=headers).status_code == 200
    shown = next(u for u in client.get("/api/subjects", headers=headers).json()["subjects"][0]["units"] if u["id"] == unit["id"])
    assert len(shown["topics"]) == 1


def test_another_student_gets_not_found_for_every_subject_call(student):
    headers, uid = student
    sid = upload(headers, "a.txt").json()["subject_id"]
    other = {"Authorization": "Bearer " + client.post("/api/guest").json()["token"]}
    assert client.patch(f"/api/subjects/{sid}", json={"name": "x"}, headers=other).status_code == 404
    assert client.delete(f"/api/subjects/{sid}", headers=other).status_code == 404
    assert client.post(f"/api/subjects/{sid}/units", json={"name": "u"}, headers=other).status_code == 404
    assert upload(other, "z.txt", sid).status_code == 404


def test_deleting_the_account_leaves_no_subject_or_unit(student):
    headers, uid = student
    sid = upload(headers, "a.txt").json()["subject_id"]
    client.post(f"/api/subjects/{sid}/units", json={"name": "Unit 9"}, headers=headers)
    accounts.erase_user(uid)
    assert db.one("SELECT COUNT(*) AS n FROM subjects WHERE user_id = ?", (uid,))["n"] == 0
    assert db.one("SELECT COUNT(*) AS n FROM units WHERE subject_id = ?", (sid,))["n"] == 0


# ---- the planner with several exams

def _topics(n_a, n_b, exam_a, exam_b, mastery=20):
    rows = [{"topic_id": i, "topic_name": f"A{i}", "mastery": mastery, "exam_date": exam_a, "subject": "A"} for i in range(n_a)]
    rows += [{"topic_id": 100 + i, "topic_name": f"B{i}", "mastery": mastery, "exam_date": exam_b, "subject": "B"} for i in range(n_b)]
    return rows


def test_two_exams_share_the_daily_minutes_and_each_has_a_revision_day():
    today = progress_data.local_today()
    a, b = today + timedelta(days=5), today + timedelta(days=12)
    plan = build_multi_plan(_topics(3, 3, a, b), today, 30)
    assert plan["days_left"] == 5 and plan["exam_date"] == a.isoformat()
    assert len(plan["days"]) == 12
    for day in plan["days"]:
        assert sum(i["minutes"] for i in day["items"]) <= 30
    eve_a = next(d for d in plan["days"] if d["date"] == (a - timedelta(days=1)).isoformat())
    eve_b = next(d for d in plan["days"] if d["date"] == (b - timedelta(days=1)).isoformat())
    assert any(i["subject"] == "A" and i["kind"] == "revise" for i in eve_a["items"])
    assert any(i["subject"] == "B" and i["kind"] == "revise" for i in eve_b["items"])
    assert all(i["subject"] == "A" for d in plan["days"][:5] for i in d["items"] if i["subject"] == "A")


def test_a_past_exam_is_ignored_and_no_future_exam_is_an_error():
    today = progress_data.local_today()
    plan = build_multi_plan(_topics(2, 2, today - timedelta(days=1), today + timedelta(days=6)), today, 30)
    assert plan["topics_total"] == 2
    with pytest.raises(ValueError):
        build_multi_plan(_topics(1, 0, today, None), today, 30)


def test_the_default_exam_covers_topics_whose_subject_has_no_date():
    today = progress_data.local_today()
    plan = build_multi_plan(_topics(2, 2, today + timedelta(days=4), None), today, 30, default_exam=today + timedelta(days=9))
    assert plan["topics_total"] == 4 and plan["signature"].count(",") == 1


def test_more_work_than_time_names_what_was_left_out():
    today = progress_data.local_today()
    plan = build_multi_plan(_topics(10, 10, today + timedelta(days=3), today + timedelta(days=4)), today, SESSION_MINUTES)
    assert plan["left_out"] and plan["topics_covered"] < plan["topics_total"]


def test_the_plan_endpoint_uses_the_subject_dates(student):
    headers, uid = student
    sid = upload(headers, "a.txt").json()["subject_id"]
    soon = (progress_data.local_today() + timedelta(days=7)).isoformat()
    client.patch(f"/api/subjects/{sid}", json={"exam_date": soon}, headers=headers)
    plan = client.get("/api/plan", headers=headers).json()
    assert plan["exam_date"] == soon and plan["plan"]["days_left"] == 7
    today = client.get("/api/today", headers=headers).json()
    assert today["exam_days_left"] == 7


# ---- checks added after review

def test_screens_loading_at_once_never_give_a_file_two_subjects(student):
    from concurrent.futures import ThreadPoolExecutor
    headers, uid = student
    for name in ("old-a.pdf", "old-b.pdf", "old-c.pdf"):
        db.execute("INSERT INTO documents (user_id, file_name) VALUES (?, ?)", (uid, name))   # files from before subjects existed
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(lambda _: subjects.ensure(uid), range(4)))
    names = sorted(r["name"] for r in db.query("SELECT name FROM subjects WHERE user_id = ?", (uid,)))
    assert names == ["old-a", "old-b", "old-c"]   # one each, named without the file ending


def test_moving_a_file_keeps_a_shared_topic_with_the_files_that_stay(student):
    headers, uid = student
    sid = upload(headers, "a.txt").json()["subject_id"]
    upload(headers, "b.txt", sid)
    first, second = [r["id"] for r in db.query("SELECT id FROM documents WHERE user_id = ? ORDER BY id", (uid,))]
    other = client.post("/api/subjects", json={"name": "Elsewhere"}, headers=headers).json()["subjects"][-1]["id"]
    assert client.put(f"/api/documents/{first}/subject", json={"subject_id": other}, headers=headers).status_code == 200
    view = {s["name"]: s for s in client.get("/api/subjects", headers=headers).json()["subjects"]}
    stayed = next(s for s in view.values() if s["id"] == sid)
    moved = view["Elsewhere"]
    assert stayed["topics_total"] >= 1 and moved["topics_total"] >= 1
    # every note is filed under a topic of its own subject
    for chunk in db.query("SELECT c.document_id, t.document_id AS owner FROM chunks c JOIN topics t ON t.id = c.topic_id WHERE c.document_id IN (?, ?)", (first, second)):
        home = db.one("SELECT subject_id FROM documents WHERE id = ?", (chunk["document_id"],))["subject_id"]
        assert db.one("SELECT subject_id FROM documents WHERE id = ?", (chunk["owner"],))["subject_id"] == home


def test_ready_counts_topics_old_papers_ask_more():
    from app.domain.planner import urgency
    assert urgency({"mastery": 50, "asked": 2}) < urgency({"mastery": 45, "asked": 0})
    assert urgency({"mastery": 50, "asked": 9}) == 20   # capped


def test_ask_and_mock_exam_can_be_for_one_subject(student):
    headers, uid = student
    sid = upload(headers, "a.txt").json()["subject_id"]
    other = {"Authorization": "Bearer " + client.post("/api/guest").json()["token"]}
    assert client.post("/api/tutor/ask", json={"question": "What is normalization?", "subject_id": sid}, headers=other).status_code == 404
    assert client.post("/api/mock-exam/start", json={"subject_id": sid}, headers=other).status_code == 404
    empty = client.post("/api/subjects", json={"name": "Empty"}, headers=headers).json()["subjects"][-1]["id"]
    assert client.post("/api/mock-exam/start", json={"subject_id": empty}, headers=headers).status_code == 400
