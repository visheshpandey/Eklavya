"""Editing your own cards, files and topics, searching everything, and taking or deleting your data."""
from fastapi.testclient import TestClient

from app import db
from app.agents import flashcards
from app.main import app

client = TestClient(app)


def guest():
    body = client.post("/api/guest").json()
    headers = {"Authorization": f"Bearer {body['token']}"}
    return headers, client.get("/api/auth/me", headers=headers).json()["id"]


def notes(user_id, name="dbms.pdf", topic="Normal forms", text="Normal forms: normalisation removes repeated data from a relation."):
    doc = db.execute("INSERT INTO documents (user_id, file_name) VALUES (?, ?)", (user_id, name))
    tid = db.execute("INSERT INTO topics (document_id, topic_name) VALUES (?, ?)", (doc, topic))
    db.execute("INSERT INTO chunks (document_id, topic_id, text) VALUES (?, ?, ?)", (doc, tid, text))
    return doc, tid


def count(sql, *args):
    return db.one(sql, args)["n"]


def test_a_student_writes_fixes_and_deletes_a_card():
    headers, user_id = guest()
    _, topic = notes(user_id)
    cards = client.post("/api/flashcards", json={"topic_id": topic, "front": "  What is 3NF? ", "back": "No transitive dependency"}, headers=headers).json()["cards"]
    assert [(c["front"], c["source"]) for c in cards] == [("What is 3NF?", "own")]
    card = cards[0]["id"]
    fixed = client.put(f"/api/flashcards/{card}", json={"front": "3NF?", "back": "Fixed"}, headers=headers).json()["cards"]
    assert (fixed[0]["front"], fixed[0]["back"]) == ("3NF?", "Fixed")
    assert client.delete(f"/api/flashcards/{card}", headers=headers).json()["cards"] == []


def test_making_cards_again_keeps_the_ones_the_student_wrote_or_fixed(monkeypatch):
    headers, user_id = guest()
    _, topic = notes(user_id)
    monkeypatch.setattr(flashcards, "llm_json", lambda *a, **k: {"cards": [{"front": "From notes", "back": "one"}]})
    old = db.execute("INSERT INTO flashcards (user_id, topic_id, front, back, source) VALUES (?, ?, 'old', 'b', 'notes')", (user_id, topic))
    flashcards.add_card(user_id, topic, "Mine", "kept")
    flashcards.generate(user_id, topic)
    fronts = [c["front"] for c in flashcards.cards_for(user_id, topic)]
    assert "Mine" in fronts
    assert not db.one("SELECT id FROM flashcards WHERE id = ?", (old,))
    fresh = db.one("SELECT id FROM flashcards WHERE user_id = ? AND source = 'notes'", (user_id,))
    flashcards.edit_card(user_id, fresh["id"], "Corrected", "two")
    flashcards.generate(user_id, topic)
    assert "Corrected" in [c["front"] for c in flashcards.cards_for(user_id, topic)]


def test_another_student_cannot_touch_cards_files_or_topics():
    headers, user_id = guest()
    doc, topic = notes(user_id)
    card = flashcards.add_card(user_id, topic, "a", "b")[0]["id"]
    other, _ = guest()
    assert client.put(f"/api/flashcards/{card}", json={"front": "x", "back": "y"}, headers=other).status_code == 404
    assert client.delete(f"/api/flashcards/{card}", headers=other).status_code == 404
    assert client.post("/api/flashcards", json={"topic_id": topic, "front": "x", "back": "y"}, headers=other).status_code == 404
    assert client.put(f"/api/documents/{doc}", json={"name": "x"}, headers=other).status_code == 404
    assert client.put(f"/api/topics/{topic}", json={"name": "x"}, headers=other).status_code == 404
    assert client.delete(f"/api/topics/{topic}", headers=other).status_code == 404
    assert client.get("/api/search?q=normalisation", headers=other).json()["notes"] == []


def test_renaming_a_file_and_a_topic():
    headers, user_id = guest()
    doc, topic = notes(user_id)
    assert client.put(f"/api/documents/{doc}", json={"name": " DBMS  unit 1 "}, headers=headers).json()["name"] == "DBMS unit 1"
    assert client.put(f"/api/topics/{topic}", json={"name": "Normalisation"}, headers=headers).status_code == 200
    assert db.one("SELECT topic_name FROM topics WHERE id = ?", (topic,))["topic_name"] == "Normalisation"
    assert client.put(f"/api/topics/{topic}", json={"name": "   "}, headers=headers).status_code == 400


def test_removing_a_topic_keeps_the_notes_and_the_hours():
    headers, user_id = guest()
    _, topic = notes(user_id)
    flashcards.add_card(user_id, topic, "a", "b")
    db.execute("INSERT INTO study_times (user_id, client_id, topic_id, kind, started_at, ended_at) VALUES (?, 'x1', ?, 'timer', '2026-12-20T10:00:00', '2026-12-20T10:10:00')",
               (user_id, topic))
    assert client.delete(f"/api/topics/{topic}", headers=headers).status_code == 200
    assert count("SELECT COUNT(*) AS n FROM flashcards WHERE user_id = ?", user_id) == 0
    assert count("SELECT COUNT(*) AS n FROM chunks WHERE document_id IN (SELECT id FROM documents WHERE user_id = ?)", user_id) == 1
    assert count("SELECT COUNT(*) AS n FROM study_times WHERE user_id = ? AND topic_id IS NULL", user_id) == 1


def test_search_looks_inside_notes_cards_doubts_and_lesson_notes():
    headers, user_id = guest()
    _, topic = notes(user_id)
    flashcards.add_card(user_id, topic, "What does normalisation remove?", "Repeated data")
    db.execute("INSERT INTO doubts (user_id, question, answer) VALUES (?, 'Why normalise?', 'Normalisation avoids anomalies')", (user_id,))
    db.execute("INSERT INTO lesson_notes (user_id, session_id, topic_id, title, points, hard, next_step) VALUES (?, 1, ?, 'Keys', ?, '[]', '')",
               (user_id, topic, db.dumps(["Normalisation needs a key"])))
    found = client.get("/api/search?q=normalisa", headers=headers).json()
    assert [len(found[k]) for k in ("notes", "cards", "doubts", "lessons")] == [1, 1, 1, 1]
    assert "normalisation" in found["notes"][0]["text"] and found["notes"][0]["topic_id"] == topic
    assert client.get("/api/search?q=normalisation%20elephants", headers=headers).json()["notes"] == []
    assert client.get("/api/search?q=", headers=headers).json()["cards"] == []


def test_the_profile_keeps_a_name_and_the_data_can_be_downloaded():
    headers, user_id = guest()
    assert client.get("/api/profile", headers=headers).json()["name"] == ""
    client.put("/api/profile", json={"name": "Asha", "course": "BCom", "semester": "2"}, headers=headers)
    assert client.get("/api/profile", headers=headers).json() == {"name": "Asha", "email": None, "course": "BCom", "semester": "2", "field": "", "likes": "", "field_used": "commerce", "guest": True}
    _, topic = notes(user_id)
    flashcards.add_card(user_id, topic, "a", "b")
    data = client.get("/api/me/export", headers=headers).json()
    assert data["you"]["name"] == "Asha" and "password_hash" not in data["you"]
    assert data["data"]["flashcards"][0]["front"] == "a" and data["data"]["chunks"] and data["data"]["topics"]


def test_a_guest_can_delete_everything_and_an_account_cannot_this_way():
    headers, user_id = guest()
    notes(user_id)
    assert client.post("/api/me/erase", headers=headers).json() == {"deleted": True}
    assert not db.one("SELECT id FROM users WHERE id = ?", (user_id,))
    assert count("SELECT COUNT(*) AS n FROM documents WHERE user_id = ?", user_id) == 0
    signed = client.post("/api/auth/signup", json={"name": "Ravi", "email": "ravi-erase@example.com", "password": "longpassword1"}).json()
    assert client.post("/api/me/erase", headers={"Authorization": f"Bearer {signed['token']}"}).status_code == 400
