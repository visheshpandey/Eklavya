"""GET /api/today: the home screen. Streak, what is due for revision, a short plan for today, the last session."""
from datetime import date, timedelta

from app import db
from app.domain.planner import build_plan
from app.domain.revision import due_topics, interval_days
from app.domain.streak import study_streak
from app.services import goal, subjects
from app.services.progress_data import active_days, local_date, local_today, topics_with_progress
from app.services.study_plan import exam_plan, usable_exam, with_asked

REVISE_MINUTES = 5
LEARN_MINUTES = 10
MAX_DUE_IN_PLAN = 2
CRAM_DAYS = 2   # an exam this close (or closer) shows the cram plan
MODE_NAMES = {"learn": "Lesson", "test": "Voice test", "debate": "Debate", "viva": "Viva practice",
              "revise": "Quick revision", "free": "Conversation"}


def _last_session(user_id: int):
    row = db.one(
        "SELECT v.study_mode, v.turns, v.started_at, t.topic_name FROM voice_sessions v "
        "LEFT JOIN topics t ON t.id = v.topic_id WHERE v.user_id = ? AND v.turns > 0 ORDER BY v.id DESC LIMIT 1",
        (user_id,))
    if not row:
        return None
    return {"mode": row["study_mode"] or "free", "mode_name": MODE_NAMES.get(row["study_mode"] or "free", "Conversation"),
            "topic": row["topic_name"], "turns": row["turns"], "date": str(local_date(row["started_at"]) or "")}


def today(user_id: int):
    day = local_today()
    topics = topics_with_progress(user_id)
    user = db.one("SELECT name, target_exam_date, daily_study_minutes FROM users WHERE id = ?", (user_id,)) or {}
    due = due_topics(topics, day)
    new = sorted((t for t in topics if t["last_practised"] is None), key=lambda t: t["mastery"])
    mission = db.one("SELECT topic_id, mission_title FROM study_missions WHERE user_id = ? AND status = 'active' "
                     "ORDER BY id DESC LIMIT 1", (user_id,))

    subjects.ensure(user_id)
    plan = _exam_plan_today(user_id, user, topics, day)
    if plan is None:
        plan = _default_plan(due, new, mission, topics)
    return _payload(user_id, user, day, topics, due, plan)


def _exam_plan_today(user_id: int, user: dict, topics, day):
    """With an exam date (the account's or a subject's), Today shows exactly what the exam planner scheduled for today (one plan, one source)."""
    if not topics:
        return None
    minutes = user.get("daily_study_minutes") or 30
    exam = usable_exam(user.get("target_exam_date"), day)
    topics = with_asked(user_id, topics)
    try:
        plan = exam_plan(user_id, topics, day, minutes, exam)
        if plan is None:
            if not exam:
                return None
            plan = build_plan(topics, day, exam, minutes)
    except ValueError:
        return None   # every exam date has passed
    items = plan["days"][0]["items"] if plan["days"] and plan["days"][0]["date"] == day.isoformat() else []
    return [{**item, "reason": "From your exam plan."} for item in items]


def _days(n) -> str:
    """"1 day", "3 days": the noun agrees with the number."""
    return f"{n} day" if n == 1 else f"{n} days"


def _default_plan(due, new, mission, topics):
    plan = [{"kind": "revise", "topic_id": t["topic_id"], "topic": t["topic_name"], "minutes": REVISE_MINUTES,
             "reason": f"Last practised {t['last_practised'].isoformat()}; at {round(t['mastery'])}% it comes back "
                       f"every {_days(interval_days(t['mastery']))}."} for t in due[:MAX_DUE_IN_PLAN]]
    planned = {item["topic_id"] for item in plan}
    by_id = {t["topic_id"]: t for t in topics}
    if mission and mission["topic_id"] in by_id and mission["topic_id"] not in planned:
        t = by_id[mission["topic_id"]]
        plan.append({"kind": "learn", "topic_id": t["topic_id"], "topic": t["topic_name"], "minutes": LEARN_MINUTES,
                     "reason": f"Your mission: {mission['mission_title']}"})
    elif new and new[0]["topic_id"] not in planned:
        t = new[0]
        plan.append({"kind": "learn", "topic_id": t["topic_id"], "topic": t["topic_name"], "minutes": LEARN_MINUTES,
                     "reason": f"Not practised yet and your weakest new topic ({round(t['mastery'])}%)."})
    return plan


def _payload(user_id, user, day, topics, due, plan):
    dates = [usable_exam(user.get("target_exam_date"), day)] + [usable_exam(d, day) for d in subjects.subject_exam_dates(user_id)]
    dates = [d for d in dates if d and d >= day]
    exam_day = min(dates) if dates else None   # the nearest exam; None for no date or one that cannot be right: the screen then shows no countdown
    exam = exam_day.isoformat() if exam_day else None
    active = active_days(user_id)
    return {
        "date": day.isoformat(),
        "name": user.get("name") or "",
        "streak": study_streak(active, day),
        "week": [(day - timedelta(days=back)) in active for back in range(6, -1, -1)],   # the last 7 days, oldest first, today last
        "has_notes": bool(topics),
        "due": [{"topic_id": t["topic_id"], "topic": t["topic_name"], "mastery": t["mastery"],
                 "overdue_days": t["overdue_days"]} for t in due],
        "plan": plan,
        "plan_minutes": sum(item["minutes"] for item in plan),
        "last_session": _last_session(user_id),
        "goal": goal.progress(goal.actions_on(user_id, day)),
        "exam_date": exam,
        "exam_days_left": (exam_day - day).days if exam_day else None,
        "cram": bool(exam_day and topics and 0 <= (exam_day - day).days <= CRAM_DAYS),   # the exam is close: Today offers the night-before plan
        "cards_total": db.one("SELECT COUNT(*) AS n FROM flashcards WHERE user_id = ?", (user_id,))["n"],
        "cards_due": db.one("SELECT COUNT(*) AS n FROM flashcards WHERE user_id = ? AND (due_on IS NULL OR due_on <= ?)",
                            (user_id, day.isoformat()))["n"],
    }
