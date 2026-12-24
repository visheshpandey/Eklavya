"""Study time (pure): splitting stretches at the student's midnight, counting each minute once, and adding them up.

A row is {"start", "end" (aware UTC datetimes), "kind", "subject_id", "topic_id"}. A piece is (start, end, row).
"""
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone


def midnight(day: date, zone) -> datetime:
    """The UTC moment the student's calendar day starts."""
    return datetime.combine(day, time(0), tzinfo=zone).astimezone(timezone.utc)


def split_days(start: datetime, end: datetime, zone):
    """[start, end) cut at each of the student's midnights: (day, start, end)."""
    while start < end:
        day = start.astimezone(zone).date()
        stop = min(end, midnight(day + timedelta(days=1), zone))
        if stop <= start:
            return
        yield day, start, stop
        start = stop


def _merge(spans: list) -> list:
    out = []
    for start, end in sorted(spans):
        if out and start <= out[-1][1]:
            out[-1] = (out[-1][0], max(out[-1][1], end))
        else:
            out.append((start, end))
    return out


def _free(start, end, covered: list):
    """The parts of [start, end) that nothing in ``covered`` (sorted, not overlapping) has taken."""
    for taken_start, taken_end in covered:
        if taken_end <= start:
            continue
        if taken_start >= end:
            break
        if taken_start > start:
            yield start, taken_start
        start = max(start, taken_end)
    if start < end:
        yield start, end


def _rank(piece):
    start, _, row = piece
    return (row.get("subject_id") is None, row["kind"] != "timer", start)


def once(pieces: list) -> list:
    """One day's pieces with no minute counted twice: the timer running during a voice lesson is one stretch of study. A shared minute
    goes to the entry that names a subject, then to the timer. Time added by hand is added as it is: its clock time means nothing."""
    by_hand = [p for p in pieces if p[2]["kind"] == "manual"]
    covered, out = [], []
    for start, end, row in sorted((p for p in pieces if p[2]["kind"] != "manual"), key=_rank):
        out += [(s, e, row) for s, e in _free(start, end, covered)]
        covered = _merge(covered + [(start, end)])
    return out + by_hand


def by_day(rows: list, zone) -> dict:
    """{day: pieces}, each minute once."""
    split = defaultdict(list)
    for row in rows:
        for day, start, end in split_days(row["start"], row["end"], zone):
            split[day].append((start, end, row))
    return {day: once(pieces) for day, pieces in split.items()}


def seconds(pieces: list) -> float:
    return sum((end - start).total_seconds() for start, end, _ in pieces)


def minutes(secs: float) -> int:
    return int(secs / 60 + 0.5)


def per_subject(pieces: list) -> dict:
    """{subject_id or None: seconds}."""
    totals = defaultdict(float)
    for start, end, row in pieces:
        totals[row.get("subject_id")] += (end - start).total_seconds()
    return dict(totals)


def change_by_topic(evidence: list) -> dict:
    """{topic_id: (mastery before the first answer, mastery after the last)} from [{topic_id, before, after, at}]."""
    out: dict = {}
    for item in sorted(evidence, key=lambda e: str(e["at"])):
        if item["before"] is None or item["after"] is None:
            continue
        first = out[item["topic_id"]][0] if item["topic_id"] in out else item["before"]
        out[item["topic_id"]] = (first, item["after"])
    return out
