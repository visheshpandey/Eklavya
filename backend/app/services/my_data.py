"""A student's own copy of what Eklavya keeps about them (GET /api/me/export). Secrets are left out, as in the owner's export."""
from app import accounts, db
from app.services.admin_export import clean

OWN = tuple(dict.fromkeys(("documents", *accounts.ADOPTED_TABLES, "agent_logs", "group_members", "challenges", "challenge_attempts")))
# rows that belong to the student through another row
CHILDREN = {
    "topics": "SELECT t.* FROM topics t JOIN documents d ON d.id = t.document_id WHERE d.user_id = ?",
    "chunks": "SELECT c.* FROM chunks c JOIN documents d ON d.id = c.document_id WHERE d.user_id = ?",
    "quiz_questions": "SELECT q.* FROM quiz_questions q JOIN topics t ON t.id = q.topic_id JOIN documents d ON d.id = t.document_id WHERE d.user_id = ?",
    "units": "SELECT u.* FROM units u JOIN subjects s ON s.id = u.subject_id WHERE s.user_id = ?",
    "transcripts": "SELECT x.* FROM transcripts x JOIN voice_sessions v ON v.id = x.session_id WHERE v.user_id = ?",
    "viva_answers": "SELECT a.* FROM viva_answers a JOIN vivas v ON v.id = a.viva_id WHERE v.user_id = ?",
    "debate_rounds": "SELECT r.* FROM debate_rounds r JOIN debates d ON d.id = r.debate_id WHERE d.user_id = ?",
    "mock_exam_items": "SELECT i.* FROM mock_exam_items i JOIN mock_exams m ON m.id = i.exam_id WHERE m.user_id = ?",
}


def export(user_id: int) -> dict:
    you = clean(db.one("SELECT * FROM users WHERE id = ?", (user_id,)) or {})
    tables = {name: [clean(r) for r in db.query(f"SELECT * FROM {name} WHERE user_id = ?", (user_id,))] for name in OWN}
    tables.update({name: [clean(r) for r in db.query(sql, (user_id,))] for name, sql in CHILDREN.items()})
    return {"you": you, "data": {name: rows for name, rows in tables.items() if rows}}
