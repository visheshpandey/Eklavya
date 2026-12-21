"""A short private note about the student for the voice tutor: name, nearest exam, weakest topics, open mistakes, last lesson.

The viva examiner gets only the name, so a viva stays fair. The note is context, never something the tutor reads out."""
from datetime import date

from app import db
from app.services import mastery_log, subjects
from app.services.progress_data import local_today, topics_with_progress

WEAK_SHOWN = 3


def _first_name(user_id: int) -> str:
    row = db.one("SELECT name FROM users WHERE id = ?", (user_id,))
    name = ((row or {}).get("name") or "").strip()
    return name.split()[0] if name and name != "Demo Student" and not name.lower().startswith("guest") else ""


def note(user_id: int, mode: str = "free") -> str:
    name = _first_name(user_id)
    if mode == "viva":
        return f"The student's name is {name}." if name else ""
    lines = [f"Name: {name}."] if name else []
    today = local_today()
    exams = []
    for text in [*subjects.subject_exam_dates(user_id), (db.one("SELECT target_exam_date FROM users WHERE id = ?", (user_id,)) or {}).get("target_exam_date")]:
        try:
            exams.append(date.fromisoformat(text))
        except (TypeError, ValueError):
            pass
    ahead = [e for e in exams if e >= today]
    if ahead:
        days = (min(ahead) - today).days
        lines.append(f"Nearest exam: in {days} day{'s' if days != 1 else ''}.")
    started = [t for t in topics_with_progress(user_id) if mastery_log.started(user_id, t["topic_id"])]
    weak = sorted(started, key=lambda t: t["mastery"])[:WEAK_SHOWN]
    if weak:
        lines.append("Weakest topics: " + ", ".join(f"{t['topic_name']} ({round(t['mastery'])}%)" for t in weak) + ".")
    open_mistakes = db.query("SELECT misconception_text FROM misconceptions WHERE user_id = ? AND resolved = 0 ORDER BY id DESC LIMIT 3", (user_id,)) 
    if open_mistakes:
        lines.append("Open mistakes: " + "; ".join(m["misconception_text"][:100] for m in open_mistakes) + ".")
    last = db.one("SELECT title, next_step, created_at FROM lesson_notes WHERE user_id = ? ORDER BY id DESC LIMIT 1", (user_id,))
    if last:
        lines.append(f"Last lesson: {last['title']}." + (f" Where to go next: {last['next_step']}" if last["next_step"] else ""))
    return "\n".join(lines)
