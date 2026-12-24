"""Subjects (a course), their units and exam dates.

A student has a few subjects; each has files, one shared list of topics, optional units and its own exam date. Every file belongs
to a subject: a file added without one gets a subject of its own, and files from before subjects existed get theirs the first
time the list is read, so nothing has to be moved by hand.

"Ready" is the share of the subject a student is ready for: mastery after forgetting, averaged over ALL its topics, with a topic
not started counting as 0. It is our estimate, not a prediction of marks.
"""
import re
from datetime import date

from app import db
from app.errors import BadRequestError, NotFoundError
from app.services import mastery_log
from app.services.progress_data import local_today

MAX_NAME = 80
MAX_EXAM_DAYS = 1100   # about three years: anything further out is a typo
FILE_ENDING = re.compile(r"\.(pdf|pptx?|docx?|txt|md|png|jpe?g|webp|heic)$", re.I)
UNIT_MARKER = re.compile(r"^\s*(?:unit|module|chapter)\b[\s\-\u2013.:]*([ivx]{1,5}|\d{1,2})\b[\s\-\u2013.:]*(.*)$", re.I)


def _clean(name, what="name") -> str:
    text = " ".join(str(name or "").split())[:MAX_NAME]
    if not text:
        raise BadRequestError(f"Please give the {what} a name.")
    return text


def _exam(text) -> str | None:
    """A valid exam date (today or later, within about three years) as ISO text; empty means no date."""
    if text in (None, ""):
        return None
    try:
        exam = date.fromisoformat(str(text))
    except ValueError as exc:
        raise BadRequestError("Exam date must look like 2026-12-15.") from exc
    days = (exam - local_today()).days
    if days < 0:
        raise BadRequestError("Pick an exam date that is today or later.")
    if days > MAX_EXAM_DAYS:
        raise BadRequestError("Pick an exam date within the next three years. Check the year you typed.")
    return exam.isoformat()


def own(user_id: int, subject_id: int) -> dict:
    row = db.one("SELECT * FROM subjects WHERE id = ? AND user_id = ?", (subject_id, user_id))
    if not row:
        raise NotFoundError("Unknown subject")
    return dict(row)


def _own_unit(user_id: int, unit_id: int) -> dict:
    row = db.one("SELECT u.* FROM units u JOIN subjects s ON s.id = u.subject_id WHERE u.id = ? AND s.user_id = ?", (unit_id, user_id))
    if not row:
        raise NotFoundError("Unknown unit")
    return dict(row)


def new_subject(user_id: int, name: str, exam_date=None) -> int:
    return db.execute("INSERT INTO subjects (user_id, name, exam_date) VALUES (?, ?, ?)", (user_id, _clean(name, "subject"), _exam(exam_date)))


def subject_name_for(file_name) -> str:
    """A file's name as a subject name: "dbms-unit2.pdf" -> "dbms-unit2"."""
    return _clean(FILE_ENDING.sub("", str(file_name or "").strip()) or "Notes", "subject")


def ensure(user_id: int) -> None:
    """Files from before subjects existed (or added some other way) each get a subject of their own.

    Several screens load at once and each may get here first: the file is claimed only while it still has no subject, and a request
    that loses that race removes the subject it made, so a file never ends up with a stray second subject."""
    for doc in db.query("SELECT id, file_name FROM documents WHERE user_id = ? AND subject_id IS NULL ORDER BY id", (user_id,)):
        with db.get_conn() as conn:
            subject = conn.execute("INSERT INTO subjects (user_id, name) VALUES (?, ?)", (user_id, subject_name_for(doc["file_name"]))).lastrowid
            claimed = conn.execute("UPDATE documents SET subject_id = ? WHERE id = ? AND subject_id IS NULL", (subject, doc["id"])).rowcount
            if not claimed:
                conn.execute("DELETE FROM subjects WHERE id = ?", (subject,))


def _topic_rows(user_id: int):
    rows = db.query(
        "SELECT t.id AS topic_id, t.topic_name, t.unit_id, d.subject_id, COALESCE(m.mastery_score, 50) AS mastery_score, m.last_updated "
        "FROM topics t JOIN documents d ON d.id = t.document_id "
        "LEFT JOIN learner_mastery m ON m.topic_id = t.id AND m.user_id = d.user_id WHERE d.user_id = ? ORDER BY t.id", (user_id,))
    return mastery_log.faded_rows(user_id, [dict(r) for r in rows], local_today())


def overview(user_id: int) -> dict:
    """Everything the Subjects screen shows."""
    ensure(user_id)
    today = local_today()
    topics = _topic_rows(user_id)
    asked = asked_counts(user_id)
    files = db.query("SELECT id, file_name, subject_id FROM documents WHERE user_id = ? ORDER BY id", (user_id,))
    units = db.query("SELECT u.* FROM units u JOIN subjects s ON s.id = u.subject_id WHERE s.user_id = ? ORDER BY u.position, u.id", (user_id,))
    out = []
    for s in db.query("SELECT * FROM subjects WHERE user_id = ? ORDER BY id", (user_id,)):
        mine = [t for t in topics if t["subject_id"] == s["id"]]
        weight = {t["topic_id"]: 1 + asked.get(t["topic_id"], 0) for t in mine}   # a topic old papers ask often counts for more
        shown = lambda t: {"topic_id": t["topic_id"], "topic_name": t["topic_name"], "started": t["started"],   # noqa: E731
                           "mastery": round(t["mastery_score"]) if t["started"] else None}
        unit_list = [{"id": u["id"], "name": u["name"], "topics": [shown(t) for t in mine if t["unit_id"] == u["id"]]}
                     for u in units if u["subject_id"] == s["id"]]
        in_unit = {u["id"] for u in unit_list}
        days_left = (date.fromisoformat(s["exam_date"]) - today).days if s["exam_date"] else None
        out.append({
            "id": s["id"], "name": s["name"], "exam_date": s["exam_date"], "days_left": days_left, "pattern": s["pattern"],
            "ready": round(sum(weight[t["topic_id"]] * t["mastery_score"] for t in mine if t["started"]) / sum(weight.values())) if mine else None,
            "topics_total": len(mine), "topics_started": sum(1 for t in mine if t["started"]),
            "files": [{"id": f["id"], "name": f["file_name"]} for f in files if f["subject_id"] == s["id"]],
            "units": unit_list, "loose_topics": [shown(t) for t in mine if t["unit_id"] not in in_unit],
        })
    user = db.one("SELECT course, semester, target_exam_date FROM users WHERE id = ?", (user_id,)) or {}
    return {"course": user.get("course") or "", "semester": user.get("semester") or "", "subjects": out}


def update_subject(user_id: int, subject_id: int, changes: dict) -> None:
    own(user_id, subject_id)
    if "name" in changes and changes["name"] is not None:
        db.execute("UPDATE subjects SET name = ? WHERE id = ?", (_clean(changes["name"], "subject"), subject_id))
    if "exam_date" in changes:
        db.execute("UPDATE subjects SET exam_date = ? WHERE id = ?", (_exam(changes["exam_date"]), subject_id))
    if "pattern" in changes:
        db.execute("UPDATE subjects SET pattern = ? WHERE id = ?", (" ".join(str(changes["pattern"] or "").split())[:200] or None, subject_id))


def delete_subject(user_id: int, subject_id: int) -> None:
    """Only an empty subject can be deleted: a file is removed from its own menu, so a subject never takes notes with it by accident."""
    own(user_id, subject_id)
    if db.one("SELECT id FROM documents WHERE subject_id = ? LIMIT 1", (subject_id,)):
        raise BadRequestError("This subject still has files. Move or remove them first.")
    drop(subject_id)


def drop(subject_id: int) -> None:
    db.execute("DELETE FROM written_attempts WHERE question_id IN (SELECT id FROM written_questions WHERE subject_id = ?)", (subject_id,))
    db.execute("DELETE FROM written_questions WHERE subject_id = ?", (subject_id,))
    db.execute("DELETE FROM papers WHERE subject_id = ?", (subject_id,))
    db.execute("DELETE FROM revision_sheets WHERE subject_id = ?", (subject_id,))
    db.execute("DELETE FROM units WHERE subject_id = ?", (subject_id,))
    db.execute("UPDATE study_times SET subject_id = NULL WHERE subject_id = ?", (subject_id,))   # the hours stay
    db.execute("DELETE FROM subjects WHERE id = ?", (subject_id,))


def forget_empty(subject_id) -> None:
    """After a file leaves a subject: a subject with no files left goes too."""
    if subject_id and not db.one("SELECT id FROM documents WHERE subject_id = ? LIMIT 1", (subject_id,)):
        drop(subject_id)


def move_document(user_id: int, document_id: int, subject_id: int) -> None:
    doc = db.one("SELECT id, subject_id FROM documents WHERE id = ? AND user_id = ?", (document_id, user_id))
    if not doc:
        raise NotFoundError("Unknown document")
    own(user_id, subject_id)
    if doc["subject_id"] == subject_id:
        return
    with db.get_conn() as conn:
        _leave_shared_topics(conn, user_id, document_id)
        conn.execute("UPDATE documents SET subject_id = ? WHERE id = ?", (subject_id, document_id))
        conn.execute("UPDATE topics SET unit_id = NULL WHERE document_id = ?", (document_id,))   # units belong to the subject the topics left
    forget_empty(doc["subject_id"])


def _leave_shared_topics(conn, user_id: int, document_id: int) -> None:
    """Before a file moves to another subject. A topic the file shares with files that stay behind stays with them (with its progress);
    the moving file's own notes on it are filed under a new topic of the same name, so neither subject loses a topic."""
    for topic in conn.execute("SELECT id FROM topics WHERE document_id = ?", (document_id,)).fetchall():
        other = conn.execute("SELECT document_id FROM chunks WHERE topic_id = ? AND document_id != ? LIMIT 1", (topic["id"], document_id)).fetchone()
        if other:
            conn.execute("UPDATE topics SET document_id = ? WHERE id = ?", (other["document_id"], topic["id"]))
    for topic in conn.execute("SELECT DISTINCT t.id, t.topic_name FROM chunks c JOIN topics t ON t.id = c.topic_id "
                              "WHERE c.document_id = ? AND t.document_id != ?", (document_id, document_id)).fetchall():
        mine = conn.execute("INSERT INTO topics (document_id, topic_name) VALUES (?, ?)", (document_id, topic["topic_name"])).lastrowid
        conn.execute("UPDATE chunks SET topic_id = ? WHERE document_id = ? AND topic_id = ?", (mine, document_id, topic["id"]))
        conn.execute("INSERT OR IGNORE INTO learner_mastery (user_id, topic_id) VALUES (?, ?)", (user_id, mine))


def add_unit(user_id: int, subject_id: int, name: str) -> int:
    own(user_id, subject_id)
    last = db.one("SELECT COALESCE(MAX(position), 0) AS p FROM units WHERE subject_id = ?", (subject_id,))["p"]
    return db.execute("INSERT INTO units (subject_id, position, name) VALUES (?, ?, ?)", (subject_id, last + 1, _clean(name, "unit")))


def rename_unit(user_id: int, unit_id: int, name: str) -> None:
    _own_unit(user_id, unit_id)
    db.execute("UPDATE units SET name = ? WHERE id = ?", (_clean(name, "unit"), unit_id))


def delete_unit(user_id: int, unit_id: int) -> None:
    _own_unit(user_id, unit_id)
    db.execute("UPDATE topics SET unit_id = NULL WHERE unit_id = ?", (unit_id,))
    db.execute("DELETE FROM units WHERE id = ?", (unit_id,))


def set_topic_unit(user_id: int, topic_id: int, unit_id) -> None:
    topic = db.one("SELECT t.id, d.subject_id FROM topics t JOIN documents d ON d.id = t.document_id WHERE t.id = ? AND d.user_id = ?", (topic_id, user_id))
    if not topic:
        raise NotFoundError("Unknown topic")
    if unit_id is not None:
        if _own_unit(user_id, unit_id)["subject_id"] != topic["subject_id"]:
            raise BadRequestError("That unit belongs to another subject.")
    db.execute("UPDATE topics SET unit_id = ? WHERE id = ?", (unit_id, topic_id))


def set_profile(user_id: int, course: str, semester: str) -> None:
    db.ensure_user(user_id)
    db.execute("UPDATE users SET course = ?, semester = ? WHERE id = ?",
               (" ".join(str(course or "").split())[:60] or None, " ".join(str(semester or "").split())[:20] or None, user_id))


def units_from_headings(subject_id: int, document_id: int) -> int:
    """Best effort for a new file: headings such as "Unit-II Types of Finite Automata" become units, and the topics filed under them join.
    Returns how many units were made."""
    made = 0
    known = {u["name"].lower(): u["id"] for u in db.query("SELECT id, name FROM units WHERE subject_id = ?", (subject_id,))}
    position = db.one("SELECT COALESCE(MAX(position), 0) AS p FROM units WHERE subject_id = ?", (subject_id,))["p"]
    current = None
    for chunk in db.query("SELECT heading, topic_id FROM chunks WHERE document_id = ? ORDER BY id", (document_id,)):
        heading = (chunk["heading"] or "").strip()
        if heading and UNIT_MARKER.match(heading):
            name = " ".join(heading.split())[:MAX_NAME]
            if name.lower() not in known:
                position += 1
                known[name.lower()] = db.execute("INSERT INTO units (subject_id, position, name) VALUES (?, ?, ?)", (subject_id, position, name))
                made += 1
            current = known[name.lower()]
        if current and chunk["topic_id"]:
            db.execute("UPDATE topics SET unit_id = ? WHERE id = ? AND unit_id IS NULL", (current, chunk["topic_id"]))
    return made


def exam_info(user_id: int) -> dict:
    """{topic_id: {"subject": name, "exam_date": iso or None}} for the planner."""
    rows = db.query("SELECT t.id AS topic_id, s.name, s.exam_date FROM topics t JOIN documents d ON d.id = t.document_id "
                    "JOIN subjects s ON s.id = d.subject_id WHERE d.user_id = ?", (user_id,))
    return {r["topic_id"]: {"subject": r["name"], "exam_date": r["exam_date"]} for r in rows}


def first_file(user_id: int, subject_id: int) -> int:
    """A file of the subject (searching one file searches its whole subject). Someone else's subject, or one with no files: not found."""
    own(user_id, subject_id)
    row = db.one("SELECT id FROM documents WHERE user_id = ? AND subject_id = ? ORDER BY id LIMIT 1", (user_id, subject_id))
    if not row:
        raise NotFoundError("That subject has no notes yet")
    return row["id"]


def asked_counts(user_id: int) -> dict:
    """{topic_id: in how many old papers it was asked}."""
    return {r["topic_id"]: r["n"] for r in db.query(
        "SELECT topic_id, COUNT(DISTINCT paper_id) AS n FROM written_questions WHERE user_id = ? AND source = 'paper' AND topic_id IS NOT NULL "
        "GROUP BY topic_id", (user_id,))}


def subject_exam_dates(user_id: int) -> list[str]:
    return [r["exam_date"] for r in db.query("SELECT exam_date FROM subjects WHERE user_id = ? AND exam_date IS NOT NULL", (user_id,))]
