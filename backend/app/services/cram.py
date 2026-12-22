"""POST /api/cram: the hour-by-hour plan for the night before an exam (domain/cram.py), from the student's own topics and old papers."""
from app import db
from app.domain.cram import build_cram
from app.errors import BadRequestError
from app.services import mastery_log, plan_agent, subjects


def cram_plan(user_id: int, hours: float, subject_id: int | None = None) -> dict:
    if subject_id is not None:
        subjects.own(user_id, subject_id)
    subjects.ensure(user_id)
    info = subjects.exam_info(user_id)
    owner = {r["id"]: r["subject_id"] for r in db.query("SELECT t.id, d.subject_id FROM topics t JOIN documents d ON d.id = t.document_id WHERE d.user_id = ?", (user_id,))}
    asked = {r["topic_id"]: r["n"] for r in db.query("SELECT topic_id, COUNT(DISTINCT paper_id) AS n FROM written_questions WHERE user_id = ? AND source = 'paper' "
                                                       "AND topic_id IS NOT NULL GROUP BY topic_id", (user_id,))}
    topics = [{"topic_id": t["topic_id"], "topic": t["topic_name"], "mastery": t["mastery"], "started": mastery_log.started(user_id, t["topic_id"]), "asked": asked.get(t["topic_id"], 0),
               "subject": (info.get(t["topic_id"]) or {}).get("subject")}
              for t in plan_agent.planning_topics(user_id) if subject_id is None or owner.get(t["topic_id"]) == subject_id]
    if not topics:
        raise BadRequestError("Add notes first, then ask for a cram plan.")
    try:
        return build_cram(topics, hours)
    except ValueError as exc:
        raise BadRequestError(str(exc)) from exc
