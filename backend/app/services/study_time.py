"""The study record: the timer's stretches (sent by the phone), time added by hand, and the time the app counts by itself
(voice lessons, tests, cards, written answers, mock exams and challenges).

Deleting a file or a subject only clears the link here: the hours a student studied are never deleted with their notes.
Times are stored as UTC text; days and weeks are the student's own calendar (see progress_data).
"""
import logging
from datetime import date, datetime, timedelta, timezone

from app import db
from app.domain import study_time as calc
from app.errors import BadRequestError, NotFoundError
from app.services.progress_data import current_zone, local_today

log = logging.getLogger(__name__)

FORMAT = "%Y-%m-%d %H:%M:%S"
MIN_SECONDS = 30                  # a shorter stretch is a slip of the finger, not study
MAX_SECONDS = 12 * 3600           # one stretch
MAX_AGE_DAYS = 60                 # how far back a phone may send, or a student may add
SKEW_SECONDS = 120                # a phone clock further off than this is put right
TOUCH_SECONDS = 45                # an answer or card rating with nothing just before it counts as this long
TOUCH_GAP = timedelta(minutes=3)  # answers closer together than this are one stretch
DEFAULT_GOAL = 60                 # minutes a day until the student picks their own
LIVE_SECONDS = 3 * 3600           # "studying now" is forgotten after this (the timer asks "still studying?" then)


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def parse(text) -> datetime:
    """An ISO or stored time as an aware UTC moment (no zone means UTC)."""
    moment = datetime.fromisoformat(str(text).strip().replace("Z", "+00:00"))
    return moment.replace(tzinfo=timezone.utc) if moment.tzinfo is None else moment.astimezone(timezone.utc)


def stamp(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).strftime(FORMAT)


def _links(user_id: int, subject_id, topic_id) -> tuple:
    """Only the student's own subject and topic are kept (a topic brings its subject). Anything else is dropped; the time stays."""
    if topic_id:
        row = db.one("SELECT t.id, d.subject_id FROM topics t JOIN documents d ON d.id = t.document_id WHERE t.id = ? AND d.user_id = ?",
                     (topic_id, user_id))
        if row:
            return row["subject_id"], row["id"]
    if subject_id and db.one("SELECT id FROM subjects WHERE id = ? AND user_id = ?", (subject_id, user_id)):
        return subject_id, None
    return None, None


def _insert(user_id, kind, start, end, subject_id, topic_id, client_id=None) -> int | None:
    with db.get_conn() as conn:
        done = conn.execute(
            "INSERT OR IGNORE INTO study_times (user_id, subject_id, topic_id, kind, started_at, ended_at, client_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (user_id, subject_id, topic_id, kind, stamp(start), stamp(end), client_id))
        return done.lastrowid if done.rowcount == 1 else None


def add(user_id: int, kind: str, start: datetime, end: datetime, subject_id=None, topic_id=None, client_id: str | None = None) -> int | None:
    """Save one stretch. Returns its id, or None when it is too short or that client_id is already saved."""
    end = min(end, start + timedelta(seconds=MAX_SECONDS))
    if (end - start).total_seconds() < MIN_SECONDS:
        return None
    subject_id, topic_id = _links(user_id, subject_id, topic_id)
    return _insert(user_id, kind, start, end, subject_id, topic_id, client_id)


# ---------------------------------------------------------------- time the app counts by itself
def add_quietly(user_id: int, kind: str, start: datetime, end: datetime, **links) -> None:
    """``add`` for the app's own records: a stretch that cannot be saved must not break what was just done."""
    try:
        add(user_id, kind, start, end, **links)
    except Exception:  # noqa: BLE001
        log.warning("Study time (%s) for user %s was not counted", kind, user_id, exc_info=True)


def add_mock(user_id: int, exam: dict, secs: int) -> None:
    """A mock exam's sitting. It belongs to a subject when every question came from that one subject."""
    found = db.query("SELECT DISTINCT d.subject_id FROM mock_exam_items i JOIN topics t ON t.id = i.topic_id "
                     "JOIN documents d ON d.id = t.document_id WHERE i.exam_id = ? AND d.user_id = ?", (exam["id"], user_id))
    start = parse(exam["started_at"])
    add_quietly(user_id, "mock", start, start + timedelta(seconds=min(secs, exam["minutes"] * 60)),
                subject_id=found[0]["subject_id"] if len(found) == 1 else None, client_id=f"mock-{exam['id']}")


def touch(user_id: int, kind: str, topic_id: int | None = None) -> None:
    """An answer or a card rating: answers close together make one stretch, so reading the explanation in between counts too.
    Never raises: the answer is already saved, and a missing minute must not undo it."""
    try:
        now = utcnow()
        subject_id, topic_id = _links(user_id, None, topic_id)
        last = db.one("SELECT id, topic_id, started_at, ended_at FROM study_times WHERE user_id = ? AND kind = ? ORDER BY ended_at DESC, id DESC LIMIT 1",
                      (user_id, kind))
        start = now - timedelta(seconds=TOUCH_SECONDS)
        if last and timedelta(0) <= now - parse(last["ended_at"]) <= TOUCH_GAP:
            if last["topic_id"] == topic_id and (now - parse(last["started_at"])).total_seconds() <= MAX_SECONDS:
                db.execute("UPDATE study_times SET ended_at = ? WHERE id = ?", (stamp(now), last["id"]))
                return
            start = parse(last["ended_at"])
        _insert(user_id, kind, start, now, subject_id, topic_id)
    except Exception:  # noqa: BLE001
        log.warning("Study time (%s) for user %s was not counted", kind, user_id, exc_info=True)


def add_voice(user_id: int, session_id: int) -> None:
    """A finished voice call the student took part in."""
    row = db.one("SELECT started_at, ended_at, turns, topic_id FROM voice_sessions WHERE id = ? AND user_id = ?", (session_id, user_id))
    if row and row["turns"] and row["ended_at"]:
        add_quietly(user_id, "voice", parse(row["started_at"]), parse(row["ended_at"]), topic_id=row["topic_id"], client_id=f"voice-{session_id}")


def add_ending_now(user_id: int, kind: str, secs: float, **links) -> None:
    """Something that has just been finished after ``secs`` seconds (a written answer, a challenge)."""
    now = utcnow()
    add_quietly(user_id, kind, now - timedelta(seconds=min(max(secs, 0), 3 * 3600)), now, **links)


# ---------------------------------------------------------------- the phone's timer and time added by hand
def sync(user_id: int, stretches: list, client_now: str = "") -> dict:
    """Finished timer stretches from the phone's queue: {"saved": [ids], "refused": [ids]}. Sending one twice saves it once.
    A phone whose clock is wrong is put right using the time it says it is now."""
    now = utcnow()
    skew = timedelta()
    if client_now:
        try:
            difference = now - parse(client_now)
            if abs(difference.total_seconds()) > SKEW_SECONDS:
                skew = difference
        except ValueError:
            pass
    saved, refused = [], []
    for item in stretches:
        try:
            start, end = parse(item["start"]) + skew, parse(item["end"]) + skew
        except (ValueError, OverflowError):
            refused.append(item["id"])
            continue
        if end <= start or end > now + timedelta(seconds=SKEW_SECONDS) or start < now - timedelta(days=MAX_AGE_DAYS):
            refused.append(item["id"])
            continue
        add(user_id, "timer", start, min(end, now), item.get("subject_id"), item.get("topic_id"), client_id=item["id"])
        saved.append(item["id"])
    return {"saved": saved, "refused": refused}


def set_live(user_id: int, on: bool) -> None:
    """Whether the student's timer is running, for "studying now" in their groups."""
    db.execute("UPDATE users SET studying_since = ? WHERE id = ?", (stamp(utcnow()) if on else None, user_id))


def add_by_hand(user_id: int, day: str, minutes: int, subject_id=None, topic_id=None) -> int:
    when = _day(day)
    today = local_today()
    if not today - timedelta(days=MAX_AGE_DAYS) <= when <= today:
        raise BadRequestError("Pick a day in the last two months.")
    zone = current_zone()
    if calc.minutes(calc.seconds(_pieces(user_id, when, when + timedelta(days=1)).get(when, []))) + minutes > 24 * 60:
        raise BadRequestError("That is more than 24 hours in one day.")
    start = calc.midnight(when, zone)
    subject_id, topic_id = _links(user_id, subject_id, topic_id)
    return _insert(user_id, "manual", start, start + timedelta(minutes=minutes), subject_id, topic_id)


def _own(user_id: int, entry_id: int) -> dict:
    row = db.one("SELECT * FROM study_times WHERE id = ? AND user_id = ?", (entry_id, user_id))
    if not row:
        raise NotFoundError("That entry is not there any more.")
    return row


def change(user_id: int, entry_id: int, minutes: int) -> None:
    """Correct how long a timer or hand-added entry was."""
    row = _own(user_id, entry_id)
    if row["kind"] not in ("timer", "manual"):
        raise BadRequestError("Only timer time can be changed. You can delete this entry instead.")
    db.execute("UPDATE study_times SET ended_at = ? WHERE id = ?", (stamp(parse(row["started_at"]) + timedelta(minutes=minutes)), entry_id))


def delete(user_id: int, entry_id: int) -> None:
    _own(user_id, entry_id)
    db.execute("DELETE FROM study_times WHERE id = ?", (entry_id,))


def goal(user_id: int) -> int:
    row = db.one("SELECT study_goal_minutes FROM users WHERE id = ?", (user_id,))
    return (row or {}).get("study_goal_minutes") or DEFAULT_GOAL


def set_goal(user_id: int, minutes: int) -> None:
    db.execute("UPDATE users SET study_goal_minutes = ? WHERE id = ?", (minutes, user_id))


# ---------------------------------------------------------------- reading it back
def _day(text) -> date:
    try:
        return date.fromisoformat(str(text))
    except ValueError as exc:
        raise BadRequestError("A day must look like 2026-12-15.") from exc


def _rows(user_id: int, first: date, after: date) -> list:
    """Every entry that touches the days first .. after-1. A topic's subject is the one it is in today."""
    zone = current_zone()
    rows = db.query(
        "SELECT s.id, s.kind, s.started_at, s.ended_at, s.topic_id, t.topic_name, COALESCE(d.subject_id, s.subject_id) AS subject_id "
        "FROM study_times s LEFT JOIN topics t ON t.id = s.topic_id LEFT JOIN documents d ON d.id = t.document_id "
        "WHERE s.user_id = ? AND s.started_at < ? AND s.ended_at > ? ORDER BY s.started_at, s.id",
        (user_id, stamp(calc.midnight(after, zone)), stamp(calc.midnight(first, zone))))
    return [{**r, "start": parse(r["started_at"]), "end": parse(r["ended_at"])} for r in rows]


def _pieces(user_id: int, first: date, after: date) -> dict:
    return calc.by_day(_rows(user_id, first, after), current_zone())


def _names(user_id: int) -> dict:
    return {r["id"]: r["name"] for r in db.query("SELECT id, name FROM subjects WHERE user_id = ?", (user_id,))}


def _minutes(pieces: list) -> int:
    return calc.minutes(calc.seconds(pieces))


def _subject_list(pieces: list, names: dict) -> list:
    totals = calc.per_subject(pieces)
    rows = [{"subject_id": sid if sid in names else None, "name": names.get(sid, ""), "minutes": calc.minutes(secs)} for sid, secs in totals.items()]
    merged: dict = {}
    for row in rows:   # entries of a deleted subject join "no subject"
        kept = merged.setdefault(row["subject_id"], {**row, "minutes": 0})
        kept["minutes"] += row["minutes"]
    return sorted((r for r in merged.values() if r["minutes"]), key=lambda r: -r["minutes"])


def _monday(day: date) -> date:
    return day - timedelta(days=day.weekday())


def summary(user_id: int) -> dict:
    """Today and this week (Monday to Sunday), with the same days of last week to compare."""
    today = local_today()
    monday = _monday(today)
    before = monday - timedelta(days=7)
    days = _pieces(user_id, before, monday + timedelta(days=7))
    names = _names(user_id)
    week = [monday + timedelta(days=i) for i in range(7)]
    week_pieces = [p for d in week for p in days.get(d, [])]
    return {
        "date": today.isoformat(),
        "goal_minutes": goal(user_id),
        "today": {"minutes": _minutes(days.get(today, [])), "subjects": _subject_list(days.get(today, []), names)},
        "week": {
            "days": [{"date": d.isoformat(), "minutes": _minutes(days.get(d, []))} for d in week],
            "minutes": _minutes(week_pieces),
            "subjects": _subject_list(week_pieces, names),
            "last_week_minutes": _minutes([p for i in range(today.weekday() + 1) for p in days.get(before + timedelta(days=i), [])]),
        },
        "last_week_total": _minutes([p for i in range(7) for p in days.get(before + timedelta(days=i), [])]),
    }


def week_minutes(user_id: int) -> int:
    monday = _monday(local_today())
    days = _pieces(user_id, monday, monday + timedelta(days=7))
    return _minutes([p for i in range(7) for p in days.get(monday + timedelta(days=i), [])])


def month(user_id: int, text: str) -> dict:
    """The diary: minutes on each day of one month ("2026-12")."""
    first = _day(f"{text}-01")
    after = (first.replace(day=28) + timedelta(days=4)).replace(day=1)
    days = _pieces(user_id, first, after)
    return {"month": text, "goal_minutes": goal(user_id),
            "days": {d.isoformat(): _minutes(p) for d, p in sorted(days.items()) if first <= d < after and _minutes(p)}}


def day_entries(user_id: int, text: str) -> dict:
    """One day of the diary: the total and each entry with its own length on that day."""
    when = _day(text)
    zone = current_zone()
    names = _names(user_id)
    rows = _rows(user_id, when, when + timedelta(days=1))
    entries = []
    for row in rows:
        parts = list(calc.split_days(row["start"], row["end"], zone))
        for piece_day, start, end in parts:
            if piece_day == when:
                entries.append({"id": row["id"], "kind": row["kind"], "start": start.astimezone(zone).strftime("%H:%M"),
                                "minutes": calc.minutes((end - start).total_seconds()), "subject": names.get(row["subject_id"], ""),
                                "topic": row["topic_name"] or "",
                                "can_change": row["kind"] in ("timer", "manual") and len(parts) == 1})   # over midnight: delete only
    return {"date": when.isoformat(), "minutes": _minutes(calc.by_day(rows, zone).get(when, [])), "entries": entries}


def _evidence(user_id: int, since: str, until: str) -> list:
    """Everything that moved a topic in the period: quiz and voice answers, and card, written and viva events."""
    return db.query(
        "SELECT topic_id, mastery_before AS before, mastery_after AS after, answered_at AS at FROM quiz_attempts "
        "WHERE user_id = ? AND answered_at >= ? AND answered_at < ? "
        "UNION ALL SELECT topic_id, mastery_before, mastery_after, at FROM mastery_events WHERE user_id = ? AND at >= ? AND at < ?",
        (user_id, since, until, user_id, since, until))


def week_report(user_id: int, start: str | None = None) -> dict:
    """A week in numbers (default: the last full week): hours, best day, what improved, mistakes cleared, tests taken."""
    this_monday = _monday(local_today())
    monday = _monday(_day(start)) if start else this_monday - timedelta(days=7)
    zone = current_zone()
    before = monday - timedelta(days=7)
    days = _pieces(user_id, before, monday + timedelta(days=7))
    week = [monday + timedelta(days=i) for i in range(7)]
    pieces = [p for d in week for p in days.get(d, [])]
    since, until = stamp(calc.midnight(monday, zone)), stamp(calc.midnight(monday + timedelta(days=7), zone))
    best = max(week, key=lambda d: _minutes(days.get(d, [])))
    answers = db.one("SELECT COUNT(*) AS n, COALESCE(SUM(is_correct), 0) AS ok FROM quiz_attempts WHERE user_id = ? AND answered_at >= ? AND answered_at < ?",
                     (user_id, since, until))
    written = db.one("SELECT COUNT(*) AS n FROM written_attempts WHERE user_id = ? AND created_at >= ? AND created_at < ?", (user_id, since, until))["n"]
    mocks = db.query("SELECT correct, total FROM mock_exams WHERE user_id = ? AND finished_at >= ? AND finished_at < ? ORDER BY id", (user_id, since, until))
    cleared = [r["misconception_text"] for r in db.query(
        "SELECT misconception_text FROM misconceptions WHERE user_id = ? AND resolved = 1 AND resolved_at >= ? AND resolved_at < ? ORDER BY id DESC",
        (user_id, since, until))]

    names = _names(user_id)
    topics = {r["id"]: r for r in db.query(
        "SELECT t.id, t.topic_name, d.subject_id FROM topics t JOIN documents d ON d.id = t.document_id WHERE d.user_id = ?", (user_id,))}
    changes = {tid: pair for tid, pair in calc.change_by_topic(_evidence(user_id, since, until)).items() if tid in topics}
    gains: dict = {}
    for tid, (first, last) in changes.items():
        gains.setdefault(topics[tid]["subject_id"], []).append(last - first)
    minutes_by_subject = {row["subject_id"]: row["minutes"] for row in _subject_list(pieces, names)}
    subject_ids = [sid for sid in {*minutes_by_subject, *gains} if sid in names or sid is None]
    subjects = [{"subject_id": sid, "name": names.get(sid, ""), "minutes": minutes_by_subject.get(sid, 0),
                 "change": round(sum(gains[sid]) / len(gains[sid])) if sid in gains else None} for sid in subject_ids]
    subjects.sort(key=lambda s: (-s["minutes"], s["name"]))
    improved = sorted(({"topic": topics[tid]["topic_name"], "before": round(first), "after": round(last)}
                       for tid, (first, last) in changes.items() if round(last) > round(first)), key=lambda r: r["before"] - r["after"])[:3]
    return {
        "from": monday.isoformat(), "to": (monday + timedelta(days=6)).isoformat(), "current": monday == this_monday,
        "minutes": _minutes(pieces),
        "previous_minutes": _minutes([p for i in range(7) for p in days.get(before + timedelta(days=i), [])]),
        "days": [{"date": d.isoformat(), "minutes": _minutes(days.get(d, []))} for d in week],
        "best_day": {"date": best.isoformat(), "minutes": _minutes(days.get(best, []))} if pieces else None,
        "subjects": subjects,
        "improved": improved,
        "cleared": cleared[:5], "cleared_count": len(cleared),
        "answers": answers["n"], "correct": answers["ok"], "written": written,
        "mocks": [{"correct": m["correct"], "total": m["total"]} for m in mocks],
    }


def hours_text(minutes: int) -> str:
    """"45 min", "2 h", "3 h 20 min" (used in the tutor's notes)."""
    hours, rest = divmod(minutes, 60)
    return f"{rest} min" if not hours else f"{hours} h" if not rest else f"{hours} h {rest} min"
