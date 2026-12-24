"""My Twin (find the planted mistakes and fix them) and Real case (the chapter as a person), typed and by voice."""
import asyncio

from fastapi.testclient import TestClient

from app import db
from app.agents import cases, fact_check, twin
from app.ai import live
from app.ai import tools as voice_tools
from app.main import app
from tests.test_live import FakeSession, collect, connect_sequence, sc
from tests.test_own_things import count, guest, notes

client = TestClient(app)

LINES = ["A primary key identifies a row.", "3NF allows transitive dependencies.", "1NF needs atomic values.",
         "A foreign key points to a key.", "BCNF is weaker than 3NF."]
TWIN = {"lines": LINES, "planted": [{"line": 1, "correct": "3NF removes transitive dependencies.", "why": "3NF forbids them.", "mistake": None},
                                    {"line": 4, "correct": "BCNF is stronger than 3NF.", "why": "It is stricter.", "mistake": None}]}
STORY = {"person": "Ravi, a shop owner", "role": "their accountant", "opening": "My new machine confuses my books.",
         "facts": ["The machine cost 100000.", "It lasts 10 years."],
         "goals": [{"text": "Ask the cost", "marks": 2}, {"text": "Ask the life of the machine", "marks": 2},
                   {"text": "Advise straight line depreciation", "marks": 3}, {"text": "Explain the yearly charge", "marks": 9}]}


def mistake(user_id, topic, text="3NF allows transitive dependencies"):
    return db.execute("INSERT INTO misconceptions (user_id, topic_id, misconception_text, label, severity) VALUES (?, ?, ?, 'x', 0.5)",
                      (user_id, topic, text))


def fake_twin(monkeypatch, answer, wrong=(), judge=None):
    asked = []

    def llm(system, prompt, required_keys=(), temperature=0.7, **_):
        asked.append(prompt)
        if "judge" in system:
            return judge or {"right": True, "feedback": "Yes."}
        return answer
    monkeypatch.setattr(twin, "llm_json", llm)
    monkeypatch.setattr(fact_check, "llm_json", lambda *a, **k: {"wrong": list(wrong)})
    return asked


def test_a_twin_answer_is_made_from_the_students_own_mistake_and_hides_the_planted_lines(monkeypatch):
    headers, user_id = guest()
    _, topic = notes(user_id)
    old = mistake(user_id, topic)
    answer = {"lines": LINES, "planted": [{**TWIN["planted"][0], "mistake": old}, TWIN["planted"][1]]}
    asked = fake_twin(monkeypatch, answer)
    made = client.post("/api/twin", json={"topic_id": topic}, headers=headers).json()
    assert "allows transitive dependencies" in asked[0]
    assert made["lines"] == LINES and made["total"] == 2 and made["common"] is False and made["found"] == []
    assert "planted" not in made and "stronger" not in str(made)


def test_a_new_student_gets_common_mistakes_and_is_told(monkeypatch):
    headers, user_id = guest()
    _, topic = notes(user_id)
    fake_twin(monkeypatch, TWIN)
    assert client.post("/api/twin", json={"topic_id": topic}, headers=headers).json()["common"] is True


def test_an_answer_with_a_mistake_nobody_planned_is_written_again_then_refused(monkeypatch):
    headers, user_id = guest()
    _, topic = notes(user_id)
    asked = fake_twin(monkeypatch, TWIN, wrong=[0])
    res = client.post("/api/twin", json={"topic_id": topic}, headers=headers)
    assert res.status_code >= 500 and len(asked) == twin.TRIES and count("SELECT COUNT(*) AS n FROM twins WHERE user_id = ?", user_id) == 0


def test_a_wrong_line_counts_only_when_it_is_fixed_and_then_the_old_mistake_is_cleared(monkeypatch):
    headers, user_id = guest()
    _, topic = notes(user_id)
    old = mistake(user_id, topic)
    fake_twin(monkeypatch, {"lines": LINES, "planted": [{**TWIN["planted"][0], "mistake": old}]}, judge={"right": False, "feedback": "Say what 3NF does."})
    twin_id = client.post("/api/twin", json={"topic_id": topic}, headers=headers).json()["twin_id"]
    url = f"/api/twin/{twin_id}/check"
    assert client.post(url, json={"line": 0, "fix": "nope"}, headers=headers).json()["result"] == "not_wrong"
    said = client.post(url, json={"line": 1, "fix": "this is wrong"}, headers=headers).json()
    assert said["result"] == "not_fixed" and said["found"] == []
    fake_twin(monkeypatch, TWIN)
    done = client.post(url, json={"line": 1, "fix": "3NF removes transitive dependencies"}, headers=headers).json()
    assert done["result"] == "right" and [f["line"] for f in done["found"]] == [1]
    assert done["mastery"]["after"] > done["mastery"]["before"]
    assert db.one("SELECT resolved FROM misconceptions WHERE id = ?", (old,))["resolved"] == 1
    assert count("SELECT COUNT(*) AS n FROM mastery_events WHERE user_id = ? AND source = 'twin'", user_id) == 1
    client.post(url, json={"line": 1, "fix": "again"}, headers=headers)   # a found line moves nothing a second time
    assert count("SELECT COUNT(*) AS n FROM mastery_events WHERE user_id = ? AND source = 'twin'", user_id) == 1
    assert client.post(f"/api/twin/{twin_id}/reveal", headers=headers).json()["all"][0]["correct"].startswith("3NF removes")
    other, _ = guest()
    assert client.post(url, json={"line": 1, "fix": "x"}, headers=other).status_code == 404
    assert client.post("/api/twin", json={"topic_id": topic}, headers=other).status_code == 404


def fake_case(monkeypatch, turn=None, agrees=(1, 2, 3, 4)):
    monkeypatch.setattr(cases, "llm_json", lambda system, prompt, required_keys=(), temperature=0.7, **_:
                        STORY if "Make one practice case" in prompt else {"yes": agrees} if "check strictly" in system
                        else (turn or {"reply": "It cost 100000.", "met": []}))


def test_a_typed_case_marks_only_goals_the_students_own_words_show(monkeypatch):
    headers, user_id = guest()
    _, topic = notes(user_id)
    fake_case(monkeypatch, {"reply": "It cost 100000.", "met": [{"id": 1, "quote": "what did the machine cost"},
                                                                {"id": 3, "quote": "use straight line depreciation"}]})
    made = client.post("/api/cases", json={"topic_id": topic}, headers=headers).json()
    assert made["person"] == "Ravi, a shop owner" and made["goals_total"] == 4 and made["report"] is None
    assert "facts" not in made and "straight line" not in str(made)
    url = f"/api/cases/{made['case_id']}"
    turn = client.post(f"{url}/say", json={"text": "What did the machine cost?"}, headers=headers).json()
    assert turn["goals_met"] == 1 and [m["who"] for m in turn["chat"]] == ["me", "them"]
    report = client.post(f"{url}/finish", headers=headers).json()["report"]
    assert (report["marks"], report["out_of"]) == (2, 10)   # 9 marks asked for a goal is held to 3
    assert report["met"][0]["quote"] == "what did the machine cost" and len(report["missed"]) == 3
    client.post(f"{url}/finish", headers=headers)
    assert count("SELECT COUNT(*) AS n FROM mastery_events WHERE user_id = ? AND source = 'case'", user_id) == 1
    assert client.post(f"{url}/say", json={"text": "more"}, headers=headers).status_code == 400
    other, _ = guest()
    assert client.post(f"{url}/say", json={"text": "hi"}, headers=other).status_code == 404


def test_a_goal_the_strict_reader_does_not_agree_with_earns_nothing(monkeypatch):
    headers, user_id = guest()
    _, topic = notes(user_id)
    fake_case(monkeypatch, {"reply": "Yes?", "met": [{"id": 1, "quote": "what did the machine cost"}]}, agrees=[])
    case_id = client.post("/api/cases", json={"topic_id": topic}, headers=headers).json()["case_id"]
    turn = client.post(f"/api/cases/{case_id}/say", json={"text": "what did the machine cost"}, headers=headers).json()
    assert turn["goals_met"] == 0


def test_a_case_nobody_spoke_in_changes_nothing_and_words_of_harm_get_the_care_card(monkeypatch):
    headers, user_id = guest()
    _, topic = notes(user_id)
    fake_case(monkeypatch)
    case_id = client.post("/api/cases", json={"topic_id": topic}, headers=headers).json()["case_id"]
    care = client.post(f"/api/cases/{case_id}/say", json={"text": "I want to kill myself"}, headers=headers).json()
    assert care["care"] and care["chat"] == []
    client.post(f"/api/cases/{case_id}/finish", headers=headers)
    assert count("SELECT COUNT(*) AS n FROM mastery_events WHERE user_id = ?", user_id) == 0


def test_the_voice_tools_note_goals_and_give_the_report(monkeypatch):
    _, user_id = guest()
    doc, topic = notes(user_id)
    fake_case(monkeypatch)
    case = cases.make(user_id, topic)
    events = []

    async def emit(event):
        events.append(event)
    ctx = voice_tools.ToolContext(user_id=user_id, document_id=doc, emit=emit, topics=[], mode="case")
    ctx.case_id, ctx.heard = case["id"], lambda: "so what did the machine cost and how long will it last"

    async def play():
        await voice_tools.case_goal(ctx, goal=1, quote="what did the machine cost")
        await voice_tools.case_goal(ctx, goal=1, quote="what did the machine cost")   # twice is once
        await voice_tools.case_goal(ctx, goal=2, quote="depreciation words never said here")
        return await voice_tools.finish_case(ctx)
    result = asyncio.run(play())
    assert result["marks"] == 4 and [e["type"] for e in events] == ["case_goal", "case_goal", "case_report"]
    assert [m["quote"] for m in events[-1]["met"]] == ["what did the machine cost", ""]
    assert {d.name for d in voice_tools.tools_for("case")[0].function_declarations} == {"case_goal", "finish_case", "report_learner_state"}


def test_a_voice_case_starts_with_the_person_and_a_dropped_call_keeps_the_story(monkeypatch):
    live._resumable.clear()
    headers, user_id = guest()
    _, topic = notes(user_id)
    token = headers["Authorization"].split()[1]
    fake_case(monkeypatch)
    connect, seen = connect_sequence(FakeSession([[sc(turn_complete=True)]]))
    monkeypatch.setattr(live, "default_connect", connect)
    with client.websocket_connect(f"/ws/voice?token={token}&mode=case&topic_id={topic}") as ws:
        events, _ = collect(ws)
    session_id = next(e["id"] for e in events if e["type"] == "session")
    start = next(e for e in events if e["type"] == "case_start")
    assert start["person"] == "Ravi, a shop owner" and start["total"] == 4
    assert "The machine cost 100000." in seen[0].system_prompt and "case begins" in seen[0].sent[0]["text"]
    again, seen2 = connect_sequence(FakeSession([[sc(turn_complete=True)]]))
    monkeypatch.setattr(live, "default_connect", again)
    with client.websocket_connect(f"/ws/voice?token={token}&mode=case&topic_id={topic}&resume={session_id}") as ws:
        collect(ws)
    assert count("SELECT COUNT(*) AS n FROM cases WHERE user_id = ?", user_id) == 1 and "Ravi" in seen2[0].system_prompt


def test_delete_my_data_and_a_deleted_file_take_twins_and_cases(monkeypatch):
    headers, user_id = guest()
    doc, topic = notes(user_id)
    fake_twin(monkeypatch, TWIN)
    fake_case(monkeypatch)
    client.post("/api/twin", json={"topic_id": topic}, headers=headers)
    client.post("/api/cases", json={"topic_id": topic}, headers=headers)
    assert client.delete(f"/api/documents/{doc}", headers=headers).status_code == 200
    for table in ("twins", "cases"):
        assert count(f"SELECT COUNT(*) AS n FROM {table} WHERE user_id = ?", user_id) == 0

