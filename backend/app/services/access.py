"""Who may open what: a student reaches only their own notes, topics and questions.

Every route that takes an id from the caller goes through one of these first. Somebody else's id answers "not found" (never
"forbidden"), so guessing ids cannot even tell whether an id exists. Ownership always comes from the document: a topic belongs to
the student who owns its document, and a question belongs to the student who owns its topic.

Imports only ``db`` and ``errors`` so any layer can use it without an import cycle.
"""
from app import db
from app.errors import NotFoundError


def find_document(user_id: int, document_id) -> dict | None:
    if not document_id:
        return None
    return db.one("SELECT id, user_id, file_name FROM documents WHERE id = ? AND user_id = ?", (document_id, user_id))


def find_topic(user_id: int, topic_id) -> dict | None:
    if not topic_id:
        return None
    return db.one("SELECT t.id, t.topic_name, t.document_id FROM topics t JOIN documents d ON d.id = t.document_id "
                  "WHERE t.id = ? AND d.user_id = ?", (topic_id, user_id))


def find_question(user_id: int, question_id) -> dict | None:
    if not question_id:
        return None
    return db.one("SELECT q.* FROM quiz_questions q JOIN topics t ON t.id = q.topic_id JOIN documents d ON d.id = t.document_id "
                  "WHERE q.id = ? AND d.user_id = ?", (question_id, user_id))


def own_document(user_id: int, document_id) -> dict:
    return find_document(user_id, document_id) or _missing("Unknown document")


def own_topic(user_id: int, topic_id) -> dict:
    return find_topic(user_id, topic_id) or _missing("Unknown topic")


def own_question(user_id: int, question_id) -> dict:
    return find_question(user_id, question_id) or _missing("Unknown question_id")


def _missing(message: str):
    raise NotFoundError(message)
