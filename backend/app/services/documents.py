"""Removing a notes document together with the progress that belongs to its topics."""
from app import db
from app.errors import BadRequestError, NotFoundError
from app.services import access, subjects

# tables that hold per-student progress keyed by topic
_PROGRESS_TABLES = ("quiz_attempts", "misconceptions", "study_missions", "learner_mastery", "learner_state", "mastery_events",
                    "flashcards", "vivas", "debates", "boards", "written_attempts", "written_questions", "twins", "cases")


def _forget_topics(conn, user_id: int, topic_ids: list) -> None:
    """Everything kept about these topics goes, except the hours studied."""
    marks = ",".join("?" * len(topic_ids))
    # rows that belong to a viva or debate on these topics go first, while the parent rows still exist
    conn.execute(f"DELETE FROM viva_answers WHERE viva_id IN (SELECT id FROM vivas WHERE user_id = ? AND topic_id IN ({marks}))",
                 (user_id, *topic_ids))
    conn.execute(f"DELETE FROM debate_rounds WHERE debate_id IN (SELECT id FROM debates WHERE user_id = ? AND topic_id IN ({marks}))",
                 (user_id, *topic_ids))
    for table in _PROGRESS_TABLES:
        conn.execute(f"DELETE FROM {table} WHERE user_id = ? AND topic_id IN ({marks})", (user_id, *topic_ids))
    conn.execute(f"DELETE FROM quiz_questions WHERE topic_id IN ({marks})", topic_ids)
    # study hours are never deleted with notes: only the link to the topic goes
    conn.execute(f"UPDATE study_times SET topic_id = NULL WHERE user_id = ? AND topic_id IN ({marks})", (user_id, *topic_ids))


def _name(name: str, limit: int) -> str:
    name = " ".join(str(name or "").split())[:limit]
    if not name:
        raise BadRequestError("Give it a name.")
    return name


def rename_document(user_id: int, document_id: int, name: str) -> str:
    access.own_document(user_id, document_id)
    name = _name(name, 160)
    db.execute("UPDATE documents SET file_name = ? WHERE id = ?", (name, document_id))
    return name


def rename_topic(user_id: int, topic_id: int, name: str) -> str:
    access.own_topic(user_id, topic_id)
    name = _name(name, 120)
    db.execute("UPDATE topics SET topic_name = ? WHERE id = ?", (name, topic_id))
    return name


def remove_topic(user_id: int, topic_id: int) -> None:
    """Remove one topic and what is kept about it. Its passages stay in the notes, so Ask still finds them."""
    access.own_topic(user_id, topic_id)
    with db.get_conn() as conn:
        _forget_topics(conn, user_id, [topic_id])
        conn.execute("UPDATE chunks SET topic_id = NULL WHERE topic_id = ?", (topic_id,))
        conn.execute("DELETE FROM topics WHERE id = ?", (topic_id,))


def delete_document(user_id: int, document_id: int) -> None:
    """Delete the document, its chunks/topics/questions and the student's progress on those topics."""
    doc = db.one("SELECT id, subject_id FROM documents WHERE id = ? AND user_id = ?", (document_id, user_id))
    if not doc:
        raise NotFoundError("Unknown document")
    with db.get_conn() as conn:
        # a topic that another file of the subject also has notes for stays: it moves to that file instead of going with this one
        for row in conn.execute("SELECT id FROM topics WHERE document_id = ?", (document_id,)).fetchall():
            other = conn.execute("SELECT document_id FROM chunks WHERE topic_id = ? AND document_id != ? LIMIT 1", (row["id"], document_id)).fetchone()
            if other:
                conn.execute("UPDATE topics SET document_id = ? WHERE id = ?", (other["document_id"], row["id"]))
        topic_ids = [row["id"] for row in conn.execute("SELECT id FROM topics WHERE document_id = ?", (document_id,))]
        if topic_ids:
            _forget_topics(conn, user_id, topic_ids)
        conn.execute("DELETE FROM chunk_embeddings WHERE chunk_id IN (SELECT id FROM chunks WHERE document_id = ?)", (document_id,))
        conn.execute("DELETE FROM chunks WHERE document_id = ?", (document_id,))
        conn.execute("DELETE FROM topics WHERE document_id = ?", (document_id,))
        conn.execute("DELETE FROM group_documents WHERE document_id = ?", (document_id,))   # no longer shared
        conn.execute("DELETE FROM documents WHERE id = ?", (document_id,))
    subjects.forget_empty(doc["subject_id"])   # the last file of a subject takes the subject with it
