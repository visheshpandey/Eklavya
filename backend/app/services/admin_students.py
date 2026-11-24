"""The owner's list of real accounts (GET /api/admin/students): who signed up, how, and how much each student has done.

Only accounts with an email count (guests and the demo student are not people who signed up). The password hash and the Google id are never
returned, only whether the account has a password or a Google sign-in. This is personal data, so the route is behind ADMIN_KEY.
"""
from datetime import datetime, timezone

from app import db
from app.errors import NotFoundError
from app.services import live_stats

# (key shown in the list, table, time column): how much each student has done, and when they were last seen
ACTIVITY = (("questions", "doubts", "created_at"), ("quiz_answers", "quiz_attempts", "answered_at"), ("voice_sessions", "voice_sessions", "started_at"),
            ("notes", "documents", "uploaded_at"), ("flashcards", "flashcards", "created_at"), ("mock_exams", "mock_exams", "started_at"))


def sign_in_methods(has_password: bool, has_google: bool) -> list:
    return [name for name, on in (("Password", has_password), ("Google", has_google)) if on]


def latest(*stamps) -> str | None:
    """The most recent of several "YYYY-MM-DD HH:MM:SS" texts, ignoring empty ones (pure)."""
    seen = [s for s in stamps if s]
    return max(seen) if seen else None


def students() -> list:
    people = db.query("SELECT id, name, email, preferred_language, daily_study_minutes, target_exam_date, created_at, password_hash, google_sub "
                      "FROM users WHERE email IS NOT NULL AND email <> '' AND guest_since IS NULL ORDER BY id DESC")
    counts = {}
    for key, table, column in ACTIVITY:
        for row in db.query(f"SELECT user_id, COUNT(*) AS n, MAX({column}) AS last FROM {table} GROUP BY user_id"):
            counts.setdefault(row["user_id"], {})[key] = (row["n"], row["last"])
    out = []
    for person in people:
        mine = counts.get(person["id"], {})
        out.append({"id": person["id"], "name": person["name"] or "", "email": person["email"],
                    "sign_in": sign_in_methods(bool(person["password_hash"]), bool(person["google_sub"])),
                    "joined": person["created_at"], "language": person["preferred_language"], "daily_minutes": person["daily_study_minutes"],
                    "exam_date": person["target_exam_date"],
                    "last_active": latest(*(mine.get(key, (0, None))[1] for key, _, _ in ACTIVITY)),
                    "activity": {key: mine.get(key, (0, None))[0] for key, _, _ in ACTIVITY}})
    return out


TIMELINE = 25   # recent actions shown for one student


def _minutes(started, ended) -> int | None:
    start, end = live_stats._parse(started), live_stats._parse(ended)
    return round((end - start).total_seconds() / 60) if start and end and end > start else None


def detail(user_id: int) -> dict:
    """Everything the owner sees when opening one student: profile, results, voice sessions, notes, topic mastery and recent actions.
    The words a student typed or was answered are not included, only what they did, on which topic, and when."""
    person = next((s for s in students() if s["id"] == user_id), None)
    if not person:
        raise NotFoundError("No such student.")
    quiz = db.one("SELECT COUNT(*) AS n, COALESCE(SUM(is_correct), 0) AS correct FROM quiz_attempts WHERE user_id = ?", (user_id,))
    voice = [{"at": row["started_at"], "minutes": _minutes(row["started_at"], row["ended_at"]), "mode": row["mode"], "language": row["language"], "turns": row["turns"] or 0}
             for row in db.query("SELECT started_at, ended_at, mode, language, turns FROM voice_sessions WHERE user_id = ? ORDER BY id DESC LIMIT 10", (user_id,))]
    notes = [{"file": row["file_name"], "at": row["uploaded_at"], "status": row["processed_status"]}
             for row in db.query("SELECT file_name, uploaded_at, processed_status FROM documents WHERE user_id = ? ORDER BY id DESC LIMIT 20", (user_id,))]
    mastery = [{"topic": row["topic_name"], "score": round(row["mastery_score"] or 0)}
               for row in db.query("SELECT t.topic_name, m.mastery_score FROM learner_mastery m JOIN topics t ON t.id = m.topic_id WHERE m.user_id = ? "
                                   "ORDER BY m.mastery_score DESC LIMIT 12", (user_id,))]
    feed = []
    for kind, table, column, extra in live_stats.EVENTS:
        for row in db.query(f"SELECT {column} AS at, {extra} AS extra FROM {table} WHERE user_id = ? ORDER BY {column} DESC LIMIT {TIMELINE}", (user_id,)):
            what = live_stats.describe(kind, row["extra"] if kind in ("ask", "quiz", "voice") else None)
            feed.append({"at": row["at"], "kind": kind, "what": f"added notes: {row['extra']}" if kind == "notes" else what})
    feed.sort(key=lambda event: event["at"] or "", reverse=True)
    groups = db.one("SELECT COUNT(*) AS n FROM group_members WHERE user_id = ?", (user_id,))["n"]
    return {**person, "quiz": {"answered": quiz["n"], "correct": int(quiz["correct"]), "accuracy": round(100 * quiz["correct"] / quiz["n"]) if quiz["n"] else None},
            "voice": voice, "voice_minutes_recent": sum(v["minutes"] or 0 for v in voice),
            "notes": notes, "mastery": mastery, "groups": groups, "timeline": feed[:TIMELINE], "as_of": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")}
