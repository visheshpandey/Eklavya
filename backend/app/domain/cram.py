"""The night-before plan (pure, no AI): the hours the student has become 25-minute study blocks with short breaks.

Topics asked most in old papers and known least come first. Topics that do not fit are listed as "skip", so the student
knows what was left out on purpose."""
BLOCK_MINUTES = 25
SHORT_BREAK = 5
LONG_BREAK = 15      # after every fourth block
MAX_HOURS = 16


def priority(topic: dict) -> float:
    """Higher = study sooner: asked often (in papers) and known little."""
    asked = topic.get("asked", 0)
    gap = 100 - topic.get("mastery", 50)
    return (1 + asked) * gap + (0.5 * asked * 100 if topic.get("started") is False else 0)


def build_cram(topics: list, hours: float) -> dict:
    """``topics``: [{topic_id, topic, mastery, asked, subject?, started?}]. Returns {blocks, skip, minutes_used, total_minutes}.

    Each block: {start, end (minutes from now), kind: study | break, topic_id, topic, subject}. Raises ValueError for no time."""
    if not hours or hours <= 0:
        raise ValueError("Say how many hours you have.")
    total = int(min(hours, MAX_HOURS) * 60)
    order = sorted(topics, key=lambda t: (-priority(t), t["mastery"], t["topic_id"]))
    blocks, clock, studied, planned = [], 0, 0, []
    for topic in order:
        if clock + BLOCK_MINUTES > total:
            break
        blocks.append({"start": clock, "end": clock + BLOCK_MINUTES, "kind": "study", "topic_id": topic["topic_id"], "topic": topic["topic"],
                       "subject": topic.get("subject"), "mastery": round(topic["mastery"]), "asked": topic.get("asked", 0)})
        clock += BLOCK_MINUTES
        studied += 1
        planned.append(topic["topic_id"])
        rest = LONG_BREAK if studied % 4 == 0 else SHORT_BREAK
        if clock + rest + BLOCK_MINUTES <= total:        # no break at the very end, and none unless another block follows
            blocks.append({"start": clock, "end": clock + rest, "kind": "break", "topic_id": None, "topic": None, "subject": None})
            clock += rest
    skip = [{"topic_id": t["topic_id"], "topic": t["topic"], "mastery": round(t["mastery"]), "asked": t.get("asked", 0)}
            for t in order if t["topic_id"] not in planned]
    return {"blocks": blocks, "skip": skip, "minutes_used": clock, "total_minutes": total, "topics_total": len(topics), "topics_covered": len(planned)}
