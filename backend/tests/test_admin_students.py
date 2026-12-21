"""The owner's student list: switched off without ADMIN_KEY, locked behind it, and never showing secrets or guests."""
import dataclasses

import conftest  # noqa: F401  (isolated DB before the app is imported)
from fastapi.testclient import TestClient

from app import db, main as app_main
from app.api.routes import admin as admin_route
from app.config import settings
from app.services import admin_students

KEY = "k" * 24


def _client(monkeypatch, key=KEY):
    monkeypatch.setattr(admin_route, "settings", dataclasses.replace(settings, admin_key=key))
    return TestClient(app_main.create_app())


def test_pure_helpers():
    assert admin_students.sign_in_methods(True, False) == ["Password"]
    assert admin_students.sign_in_methods(True, True) == ["Password", "Google"]
    assert admin_students.sign_in_methods(False, False) == []
    assert admin_students.latest(None, "2026-11-01 10:00:00", "2026-11-02 09:00:00", None) == "2026-11-02 09:00:00"
    assert admin_students.latest(None, None) is None


def test_switched_off_without_a_key(monkeypatch):
    client = _client(monkeypatch, key="")
    assert client.get("/api/admin/students", headers={"X-Admin-Key": "anything"}).status_code == 404


def test_wrong_or_missing_key_is_refused(monkeypatch):
    client = _client(monkeypatch)
    assert client.get("/api/admin/students").status_code == 401
    assert client.get("/api/admin/students", headers={"X-Admin-Key": "wrong"}).status_code == 401


def test_guessing_the_key_is_limited(monkeypatch):
    client = _client(monkeypatch)
    codes = [client.get("/api/admin/students", headers={"X-Admin-Key": f"guess{i}"}).status_code for i in range(12)]
    assert codes[0] == 401 and codes[-1] == 429


def test_export_needs_the_key_and_leaves_out_secrets(monkeypatch):
    db.execute("INSERT INTO users (name, email, password_hash, google_sub) VALUES (?, ?, ?, ?)", ("Mira", "adm-mira@example.test", "HASH-VALUE", "SUB-VALUE"))
    db.execute("INSERT INTO password_resets (user_id, token_hash) VALUES (1, 'RESET-TOKEN')")
    client = _client(monkeypatch)
    assert client.get("/api/admin/export").status_code == 401
    res = client.get("/api/admin/export", headers={"X-Admin-Key": KEY})
    assert res.status_code == 200 and "attachment" in res.headers["content-disposition"] and res.headers["cache-control"] == "no-store"
    body = res.json()
    assert any(u["email"] == "adm-mira@example.test" for u in body["tables"]["users"]) and body["counts"]["users"] == len(body["tables"]["users"])
    assert "doubts" in body["tables"] and "chunk_embeddings" not in body["tables"] and "password_resets" not in body["tables"]
    assert "HASH-VALUE" not in res.text and "SUB-VALUE" not in res.text and "RESET-TOKEN" not in res.text
    assert _client(monkeypatch, key="").get("/api/admin/export", headers={"X-Admin-Key": KEY}).status_code == 404   # switched off without a key


def test_lists_real_accounts_only_and_never_secrets(monkeypatch):
    db.execute("INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)", ("Asha Rao", "adm-asha@example.test", "SECRET-HASH", "2026-11-20 08:00:00"))
    google = db.execute("INSERT INTO users (name, email, google_sub) VALUES (?, ?, ?)", ("Dev Mehta", "adm-dev@example.test", "SECRET-SUB"))
    db.execute("INSERT INTO users (name, guest_since) VALUES ('Guest', '2026-11-20T00:00:00')")
    db.execute("INSERT INTO doubts (user_id, question, answer, topic, grounded, created_at) VALUES (?, ?, ?, ?, ?, ?)", (google, "q", "a", "Joins", 1, "2026-11-22 10:00:00"))
    res = _client(monkeypatch).get("/api/admin/students", headers={"X-Admin-Key": KEY})
    assert res.status_code == 200 and res.headers["cache-control"] == "no-store"
    people = {p["email"]: p for p in res.json()["students"]}
    assert {"adm-asha@example.test", "adm-dev@example.test"} <= set(people) and all(p["email"] for p in people.values())
    assert people["adm-asha@example.test"]["sign_in"] == ["Password"] and people["adm-asha@example.test"]["joined"] == "2026-11-20 08:00:00"
    assert people["adm-dev@example.test"]["sign_in"] == ["Google"] and people["adm-dev@example.test"]["activity"]["questions"] == 1
    assert people["adm-dev@example.test"]["last_active"] == "2026-11-22 10:00:00"
    assert "SECRET" not in res.text and "password_hash" not in res.text and "google_sub" not in res.text


def test_one_student_in_detail_without_what_they_typed(monkeypatch):
    uid = db.execute("INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)", ("Kavya", "adm-kavya@example.test", "H", "2026-11-01 08:00:00"))
    doc = db.execute("INSERT INTO documents (user_id, file_name, uploaded_at) VALUES (?, ?, ?)", (uid, "dbms-unit1.pdf", "2026-11-02 09:00:00"))
    topic = db.execute("INSERT INTO topics (document_id, topic_name) VALUES (?, ?)", (doc, "Normalization"))
    db.execute("INSERT INTO learner_mastery (user_id, topic_id, mastery_score) VALUES (?, ?, ?)", (uid, topic, 72.4))
    for ok in (1, 1, 0):
        db.execute("INSERT INTO quiz_attempts (user_id, topic_id, is_correct, answered_at) VALUES (?, ?, ?, ?)", (uid, topic, ok, "2026-11-03 10:00:00"))
    db.execute("INSERT INTO voice_sessions (user_id, started_at, ended_at, mode, language, turns) VALUES (?, ?, ?, ?, ?, ?)",
               (uid, "2026-11-03 11:00:00", "2026-11-03 11:12:00", "tutor", "hinglish", 9))
    db.execute("INSERT INTO doubts (user_id, question, answer, topic, grounded, created_at) VALUES (?, ?, ?, ?, ?, ?)",
               (uid, "my private question text", "private answer text", "Normalization", 1, "2026-11-03 12:00:00"))
    client = _client(monkeypatch)
    assert client.get(f"/api/admin/students/{uid}").status_code == 401
    body = client.get(f"/api/admin/students/{uid}", headers={"X-Admin-Key": KEY}).json()
    assert body["email"] == "adm-kavya@example.test" and body["quiz"] == {"answered": 3, "correct": 2, "accuracy": 67}
    assert body["voice"][0]["minutes"] == 12 and body["notes"][0]["file"] == "dbms-unit1.pdf" and body["mastery"] == [{"topic": "Normalization", "score": 72}]
    assert body["timeline"][0]["what"] == "asked a question about Normalization" and any("dbms-unit1.pdf" in e["what"] for e in body["timeline"])
    assert "private question text" not in str(body) and "private answer text" not in str(body) and "password_hash" not in str(body) and "google_sub" not in str(body)
    assert client.get("/api/admin/students/999999", headers={"X-Admin-Key": KEY}).status_code == 404
