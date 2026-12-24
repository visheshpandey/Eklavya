"""A short private note about the student for the voice tutor: name, nearest exam, weakest topics, open mistakes, last lesson.

The viva examiner gets only the name, so a viva stays fair. The note is context, never something the tutor reads out."""
import logging
from datetime import date, timedelta

from app import db
from app.services import learner, mastery_log, study_time, subjects
from app.services.progress_data import local_today, topics_with_progress

WEAK_SHOWN = 3
log = logging.getLogger(__name__)


def _first_name(user_id: int) -> str:
    row = db.one("SELECT name FROM users WHERE id = ?", (user_id,))
    name = ((row or {}).get("name") or "").strip()
    return name.split()[0] if name and name != "Demo Student" and not name.lower().startswith("guest") else ""


def _week_line(label: str, report: dict) -> str:
    """"Last week: 6 h 10 min of study. DBMS 3 h (mastery +12), Maths 4 h (not tested). 40 questions, 31 right." """
    parts = []
    for row in report["subjects"][:4]:
        if row["name"]:
            change = "not tested" if row["change"] is None else f"mastery {row['change']:+d}"
            parts.append(f"{row['name']} {study_time.hours_text(row['minutes'])} ({change})")
    line = f"{label}: {study_time.hours_text(report['minutes'])} of study."
    if parts:
        line += " " + ", ".join(parts) + "."
    if report["answers"]:
        line += f" {report['answers']} test questions, {report['correct']} right."
    if report["cleared_count"]:
        line += f" {report['cleared_count']} old mistakes cleared."
    return line


def _study_lines(user_id: int, about: str) -> list:
    """What the study record says. In a talk about the week: this week and last week in full; otherwise one line."""
    try:
        if about != "week":
            week = study_time.summary(user_id)["week"]
            if not week["minutes"]:
                return []
            by_subject = ", ".join(f"{s['name']} {study_time.hours_text(s['minutes'])}" for s in week["subjects"][:3] if s["name"])
            return [f"Study time this week: {study_time.hours_text(week['minutes'])}" + (f" ({by_subject})." if by_subject else ".")]
        this_monday = local_today() - timedelta(days=local_today().weekday())
        last, this = study_time.week_report(user_id), study_time.week_report(user_id, this_monday.isoformat())
        best = f" Best day last week: {date.fromisoformat(last['best_day']['date']):%A}." if last["best_day"] else ""
        return [_week_line("Last week", last) + best, _week_line("This week so far", this),
                f"Daily study target: {study_time.hours_text(study_time.goal(user_id))}."]
    except Exception:  # noqa: BLE001 - the note is extra context: a call must still start without it
        log.warning("No study record for the tutor's note (user %s)", user_id, exc_info=True)
        return []


def note(user_id: int, mode: str = "free", about: str = "") -> str:
    name = _first_name(user_id)
    if mode == "viva":
        return f"The student's name is {name}." if name else ""
    lines = [f"Name: {name}."] if name else []
    about_them = learner.describe(user_id)
    if about_them:
        lines.append(about_them)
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
    lines += _study_lines(user_id, about)
    return "\n".join(lines)
