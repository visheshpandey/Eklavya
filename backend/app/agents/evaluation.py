"""Evaluation agent: grade a typed/spoken answer server-side, name the misconception, update mastery.

grade() is the contract P3's grade_answer tool and POST /api/quiz/submit both call.
"""
import re

from app import db
from app.agents import misconception
from app.agents.logger import log_agent
from app.domain.mastery import severity_for, update_mastery
from app.services import access, study_time

# speech recognisers often write letters as words
SPOKEN_LETTERS = {"ay": "A", "eh": "A", "bee": "B", "be": "B", "see": "C", "sea": "C", "dee": "D"}


CLEARED_BY_OTHERS = 3


def parse_choice(answer: str, options):
    """Return 'A'-'D' or None if the answer cannot be mapped to an option."""
    text = (answer or "").strip()
    if not text:
        return None
    words = re.findall(r"[\w']+", text.lower())
    short = len(words) <= 4
    m = re.search(r"\boption\s*([abcd])\b", text, re.I)
    if m:
        return m.group(1).upper()
    if short:
        for w in words:
            if w in ("a", "b", "c", "d"):
                return w.upper()
            if w in SPOKEN_LETTERS:
                return SPOKEN_LETTERS[w]
    # longer answers: match the option text the student repeated
    ans = set(re.findall(r"\w+", text.lower()))
    best, best_score = None, 0.0
    for i, opt in enumerate(options):
        body = re.sub(r"^[A-D][.)]\s*", "", opt)
        toks = set(re.findall(r"\w+", body.lower()))
        if not toks:
            continue
        score = len(ans & toks) / len(toks)
        if score > best_score:
            best, best_score = "ABCD"[i], score
    return best if best_score >= 0.6 else None


def grade(user_id: int, question_id: int, student_answer: str, confidence: float = None, retry_of: dict = None, timed: bool = True):
    """Grade one answer. ``retry_of`` = {attempt_id, mastery_before} when the student answers the same question again
    in the same session (after a hint or a follow-up): only the final answer counts, so mastery is computed from the
    value before the first try and the earlier attempt row is replaced instead of a new one being added."""
    q = access.own_question(user_id, question_id)   # grading writes mastery and shows the answer: only for the student's own questions
    options = db.loads(q["options"], [])
    letter = parse_choice(student_answer, options)
    if letter is None:
        return {"unclear": True, "is_correct": None, "misconception": None,
                "message": "Could not tell which option was chosen. Ask the student to say A, B, C or D."}

    if confidence is None:  # derived from the latest voice tone signal when the caller gave none
        confidence = db.latest_confidence(user_id)
    confidence = min(max(float(confidence), 0.0), 1.0)

    topic_id = q["topic_id"]
    is_correct = letter == q["correct"]
    found = None
    if not is_correct:  # may call Gemini; do it before any write so a failure leaves no partial state
        found = misconception.classify(q, letter, student_answer)
        found["severity"] = severity_for(confidence)
    row = db.one("SELECT mastery_score FROM learner_mastery WHERE user_id = ? AND topic_id = ?", (user_id, topic_id))
    before = retry_of["mastery_before"] if retry_of else (row["mastery_score"] if row else 50.0)
    again = is_correct and bool(db.one(   # the same question already solved earlier (not the attempt being replaced)
        "SELECT id FROM quiz_attempts WHERE user_id = ? AND question_id = ? AND is_correct = 1 AND id != ?",
        (user_id, question_id, retry_of["attempt_id"] if retry_of else 0)))
    after = update_mastery(before, is_correct, confidence, repeat=again)
    db.execute(
        "INSERT INTO learner_mastery (user_id, topic_id, mastery_score, confidence_score) VALUES (?, ?, ?, ?) "
        "ON CONFLICT(user_id, topic_id) DO UPDATE SET mastery_score = excluded.mastery_score, "
        "confidence_score = excluded.confidence_score, last_updated = CURRENT_TIMESTAMP",
        (user_id, topic_id, after, confidence))

    if not is_correct:
        db.execute(
            "INSERT INTO misconceptions (user_id, topic_id, misconception_text, label, severity, question_id) VALUES (?, ?, ?, ?, ?, ?)",
            (user_id, topic_id, found["text"], found["label"], found["severity"], question_id))

    if retry_of:
        attempt_id = retry_of["attempt_id"]
        db.execute("UPDATE quiz_attempts SET student_answer = ?, is_correct = ?, confidence = ?, mastery_after = ?, "
                   "answered_at = CURRENT_TIMESTAMP WHERE id = ?", (student_answer, int(is_correct), confidence, after, attempt_id))
    else:
        attempt_id = db.execute(
            "INSERT INTO quiz_attempts (user_id, topic_id, question_id, question, student_answer, is_correct,"
            " confidence, mastery_before, mastery_after) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (user_id, topic_id, question_id, q["question"], student_answer, int(is_correct), confidence, before, after))

    if timed:   # the time spent on tests counts in the study record (a mock exam counts its whole sitting instead)
        study_time.touch(user_id, "test", topic_id)
    resolved = _resolve(user_id, topic_id, question_id) if is_correct else 0   # after the attempt is saved: it counts too
    topic = db.one("SELECT topic_name FROM topics WHERE id = ?", (topic_id,))["topic_name"]
    if is_correct:
        action = "Review next question" + (f"; resolved {resolved} misconception{'' if resolved == 1 else 's'}" if resolved else "")
        log_agent(user_id, "evaluation", f"Correct on {topic} (confidence {confidence:.2f})",
                  f"Mastery {before} -> {after}", action, confidence)
    else:
        action = "Generate a mission to fix this misconception"
        log_agent(user_id, "misconception", f"Wrong on {topic}: chose {letter}, correct {q['correct']}",
                  f"Diagnosis [{found['label']}, {found['severity']}]: {found['text']}",
                  action, confidence)

    return {
        "is_correct": is_correct, "chosen": letter, "correct_answer": q["correct"],
        "explanation": q["explanation"], "topic": topic, "topic_id": topic_id,
        "misconception": found, "misconceptions_resolved": resolved,
        "confidence_used": confidence, "mastery_before": before, "mastery_after": after,
        "recommended_action": action, "attempt_id": attempt_id, "retry": bool(retry_of),
    }


def _resolve(user_id: int, topic_id: int, question_id: int) -> int:
    """A mistake is cleared by solving the question it was made on, or by solving ``CLEARED_BY_OTHERS`` different questions of the
    topic since. One right answer about something else in the topic does not show it is gone."""
    with db.get_conn() as c:
        cur = c.execute(
            "UPDATE misconceptions SET resolved = 1, resolved_at = CURRENT_TIMESTAMP WHERE user_id = ? AND topic_id = ? AND resolved = 0 AND (question_id = ? OR "
            "(SELECT COUNT(DISTINCT a.question_id) FROM quiz_attempts a WHERE a.user_id = misconceptions.user_id "
            "AND a.topic_id = misconceptions.topic_id AND a.is_correct = 1 AND a.answered_at >= misconceptions.detected_at) >= ?)",
            (user_id, topic_id, question_id, CLEARED_BY_OTHERS))
        return cur.rowcount
