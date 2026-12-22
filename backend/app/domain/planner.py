"""Exam-date planner (pure): a day-by-day plan from today to the exam.

Weak topics get more sessions, spread out over the days (spacing helps memory); the last day before the
exam is a light full revision. Each session is SESSION_MINUTES long.
"""
import math
from datetime import date, timedelta

SESSION_MINUTES = 15
FINAL_REVIEW_MINUTES = 10   # each topic in the last-day revision
TARGET_MASTERY = 85        # aim for this before the exam
GAIN_PER_SESSION = 12      # rough mastery gained by one focused session
MAX_SESSIONS_PER_TOPIC = 4
MAX_DAYS = 60
ASKED_BONUS = 10           # each old paper that asked a topic plans it as if 10 points weaker...
MAX_ASKED_BONUS = 30       # ...up to 30


def urgency(topic: dict) -> float:
    """Lower is planned first: weak topics, and topics old papers ask often (``asked`` = in how many papers)."""
    return topic["mastery"] - min(MAX_ASKED_BONUS, ASKED_BONUS * topic.get("asked", 0))


def sessions_needed(mastery: float) -> int:
    if mastery >= TARGET_MASTERY:
        return 1           # a quick review only
    return min(MAX_SESSIONS_PER_TOPIC, max(1, math.ceil((TARGET_MASTERY - mastery) / GAIN_PER_SESSION)))


def build_plan(topics, today: date, exam_date: date, minutes_per_day: int = 30):
    """``topics``: [{topic_id, topic_name, mastery}]. Returns {days_left, days: [{date, items: [...]}]}.

    Items: {topic_id, topic, kind: learn | test | revise, minutes}. A day never holds more than ``minutes_per_day`` of
    work; ``unscheduled`` counts sessions that did not fit, and ``left_out`` names the topics that got no session at all (the
    strongest go first, because the weakest are planned first). Raises ValueError for an exam date that is not after today.
    """
    days_left = (exam_date - today).days
    if days_left < 1:
        raise ValueError("Pick an exam date after today.")
    study_days = min(days_left, MAX_DAYS)
    dates = [today + timedelta(days=i) for i in range(study_days)]
    per_day = max(1, minutes_per_day // SESSION_MINUTES)
    final_review = study_days >= 3                       # keep the last day for a full revision
    working = dates[:-1] if final_review else dates
    load = {d: [] for d in dates}
    unscheduled = 0

    for t in sorted(topics, key=urgency):
        count = sessions_needed(t["mastery"])
        for n in range(count):
            target = min(len(working) - 1, round(n * len(working) / count))   # spread the sessions out
            # the first day at or after the target with room (then wrap around). When every day is full the session is
            # left out (weakest topics are scheduled first, so the strongest lose out): a plan must fit the daily minutes
            order = list(range(target, len(working))) + list(range(0, target))
            day = next((working[i] for i in order if len(load[working[i]]) < per_day), None)
            if day is None:
                unscheduled += 1
                continue
            if n == 0 and t["mastery"] < 60:
                kind = "learn"
            elif t["mastery"] >= TARGET_MASTERY:
                kind = "revise"
            else:
                kind = "test"
            load[day].append({"topic_id": t["topic_id"], "topic": t["topic_name"], "kind": kind, "minutes": SESSION_MINUTES})

    if final_review:
        weakest = sorted(topics, key=urgency)[: max(1, minutes_per_day // FINAL_REVIEW_MINUTES)]   # fits the budget
        load[dates[-1]] = [{"topic_id": t["topic_id"], "topic": t["topic_name"], "kind": "revise", "minutes": FINAL_REVIEW_MINUTES}
                           for t in weakest]
    planned = {item["topic_id"] for items in load.values() for item in items}
    left_out = [{"topic_id": t["topic_id"], "topic": t["topic_name"], "mastery": t["mastery"]}
                for t in sorted(topics, key=urgency) if t["topic_id"] not in planned]
    return {"days_left": days_left, "unscheduled": unscheduled, "topics_total": len(topics), "topics_covered": len(topics) - len(left_out),
            "left_out": left_out,
            "days": [{"date": d.isoformat(), "items": sorted(load[d], key=lambda i: i["kind"] != "learn")} for d in dates]}


def build_multi_plan(topics, today: date, minutes_per_day: int = 30, default_exam: date | None = None):
    """A plan for several exams at once. ``topics``: [{topic_id, topic_name, mastery, exam_date (date or None), subject}].

    A topic without its own date uses ``default_exam``; one with neither (or with a date that has passed) is not planned.
    The exams share each day's minutes: the nearest exam is planned first, so it gets the best days, and the day before each
    exam is a light revision of that subject. Returns the same shape as build_plan (``days_left`` and ``exam_date`` are for the
    nearest exam), items carry ``subject``, and ``signature`` changes whenever the exam dates do.
    Raises ValueError when no topic has an exam still ahead."""
    groups = {}
    for t in topics:
        exam = t.get("exam_date") or default_exam
        if exam is not None and (exam - today).days >= 1:
            groups.setdefault(exam, []).append(t)
    if not groups:
        raise ValueError("Pick an exam date after today.")
    exams = sorted(groups)
    nearest = exams[0]
    span = min(max((e - today).days for e in exams), MAX_DAYS)
    dates = [today + timedelta(days=i) for i in range(span)]
    load = {d: [] for d in dates}
    used = {d: 0 for d in dates}
    unscheduled = 0

    def room(day, need):
        return used[day] + need <= max(minutes_per_day, need)

    def place(day, item):
        load[day].append(item)
        used[day] += item["minutes"]

    def item(t, kind, mins):
        return {"topic_id": t["topic_id"], "topic": t["topic_name"], "kind": kind, "minutes": mins, "subject": t.get("subject"),
                "exam_date": t["exam_date"].isoformat() if t.get("exam_date") else None}

    for exam in exams:
        group = [{**t, "exam_date": exam} for t in groups[exam]]
        last = min((exam - today).days, MAX_DAYS)               # study days before this exam
        final_review = last >= 3
        working = dates[: last - 1] if final_review else dates[:last]
        for t in sorted(group, key=urgency):
            count = sessions_needed(t["mastery"])
            for n in range(count):
                target = min(len(working) - 1, round(n * len(working) / count))
                order = list(range(target, len(working))) + list(range(0, target))
                day = next((working[i] for i in order if room(working[i], SESSION_MINUTES)), None)
                if day is None:
                    unscheduled += 1
                    continue
                kind = "learn" if (n == 0 and t["mastery"] < 60) else "revise" if t["mastery"] >= TARGET_MASTERY else "test"
                place(day, item(t, kind, SESSION_MINUTES))
        if final_review:
            eve = dates[last - 1]
            for t in sorted(group, key=urgency)[: max(1, minutes_per_day // FINAL_REVIEW_MINUTES)]:
                if room(eve, FINAL_REVIEW_MINUTES):
                    place(eve, item(t, "revise", FINAL_REVIEW_MINUTES))

    planned = {i["topic_id"] for items in load.values() for i in items}
    every = [t for g in groups.values() for t in g]
    left_out = [{"topic_id": t["topic_id"], "topic": t["topic_name"], "mastery": t["mastery"], "subject": t.get("subject")}
                for t in sorted(every, key=urgency) if t["topic_id"] not in planned]
    return {"days_left": (nearest - today).days, "exam_date": nearest.isoformat(), "unscheduled": unscheduled,
            "topics_total": len(every), "topics_covered": len(every) - len(left_out), "left_out": left_out,
            "signature": ",".join(e.isoformat() for e in exams),
            "days": [{"date": d.isoformat(), "items": sorted(load[d], key=lambda i: i["kind"] != "learn")} for d in dates]}
