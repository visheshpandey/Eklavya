"""Quiz agent: pick the weakest topic, serve stored questions, top up with Gemini when short.

Questions are stored with a per-wrong-option misconception so grading can name the exact
root error without another LLM call (and the demo keeps working if the LLM is down).
"""
import logging

from app import db
from app.agents.logger import log_agent
from app.ai.gemini import extract_list, llm_json
from app.domain import retrieval
from app.domain.quizmix import mix_question
from app.domain.misconceptions import LABELS
from app.errors import AppError, LLMError
from app.services import access, learner

log = logging.getLogger(__name__)

SYSTEM = "You write multiple-choice questions that expose specific misconceptions. Respond with valid JSON only."


def weakest_topic(user_id: int, document_id: int = None):
    """Topic with the lowest mastery (that has chunks); None if the user has no topics."""
    sql = ("SELECT m.topic_id, m.mastery_score, t.topic_name FROM learner_mastery m "
           "JOIN topics t ON t.id = m.topic_id WHERE m.user_id = ?")
    args = [user_id]
    if document_id:
        sql += " AND t.document_id = ?"
        args.append(document_id)
    rows = db.query(sql + " ORDER BY m.mastery_score ASC, m.topic_id ASC", tuple(args))
    return rows[0] if rows else None


def ranked(user_id: int, topic_id: int, exclude=()):
    """The topic's questions in the order this student should meet them, and the ids they have never seen.

    Never seen first, then questions they last answered wrong, then ones they solved (the one solved longest ago first).
    One picker for the quiz, the voice test and the mock exam, so a second test does not repeat the first.
    """
    rows = db.query("SELECT * FROM quiz_questions WHERE topic_id = ? ORDER BY id", (topic_id,))
    last = {}
    for a in db.query("SELECT question_id, is_correct, answered_at FROM quiz_attempts "
                      "WHERE user_id = ? AND topic_id = ? AND question_id IS NOT NULL ORDER BY answered_at, id", (user_id, topic_id)):
        last[a["question_id"]] = (1 if a["is_correct"] else 2, str(a["answered_at"]))   # the latest answer wins
    skip = set(exclude)

    def key(q):
        tier, when = (0, "") if q["id"] not in last else (last[q["id"]][0] ^ 3, last[q["id"]][1])   # wrong (1) before solved (2)
        return tier, when, q["id"]
    rows = sorted((q for q in rows if q["id"] not in skip), key=key)
    return rows, {q["id"] for q in rows if q["id"] not in last}


def _public(q, topic_name):
    """Question as the student sees it: never includes the answer or misconceptions."""
    return {"question_id": q["id"], "topic_id": q["topic_id"], "topic": topic_name,
            "question": q["question"], "options": db.loads(q["options"], []),
            "difficulty": q["difficulty"]}


def _generate_with_llm(topic_id: int, count: int, difficulty: str):
    topic = db.one("SELECT id, document_id, topic_name FROM topics WHERE id = ?", (topic_id,))
    if not topic:
        return []
    chunks = retrieval.retrieve(topic["document_id"], topic["topic_name"], k=4)
    context = "\n\n".join(c["text"] for c in chunks) or topic["topic_name"]
    known = [r["question"] for r in db.query("SELECT question FROM quiz_questions WHERE topic_id = ? ORDER BY id DESC LIMIT 25", (topic_id,))]
    already = ("\nQuestions that already exist for this topic. Do not repeat or reword any of them; ask about other ideas or other angles:\n"
               + "\n".join(f"- {q[:160]}" for q in known) + "\n") if known else ""
    source = ("using standard knowledge of this topic at the student's level (the notes below are a syllabus that only names it; keep to how it is taught there)"
              if retrieval.is_outline(chunks) else "using ONLY the notes below")
    prompt = f"""Write exactly {count} {difficulty}-level multiple-choice questions about "{topic['topic_name']}", {source}.
Return JSON:
{{"questions": [{{
  "question": "text",
  "options": ["A. ...", "B. ...", "C. ...", "D. ..."],
  "correct": "A",
  "explanation": "why it is correct",
  "misconceptions": {{"B": {{"label": "<one of {', '.join(LABELS)}>", "text": "the wrong belief that makes a student choose B"}}}}
}}]}}
Every wrong option must have a misconceptions entry. Make wrong options plausible, each reflecting a different wrong belief.
Use DIFFERENT numbers and examples from the ones in the notes (a question must not repeat a worked example from the notes, or the student only has to copy it). Ask about the idea, with fresh values.
{already}
Notes:
{context}"""
    owner = learner.of_topic(topic_id)
    prompt = "\n".join(x for x in (learner.describe(owner), learner.exam_style(owner), prompt) if x)
    data = llm_json(SYSTEM, prompt, temperature=0.6)
    ids = []
    for q in extract_list(data, "questions", "quiz"):
        try:
            opts, correct = q["options"], str(q["correct"]).strip().upper()[:1]
            if len(opts) != 4 or correct not in "ABCD":
                continue
            opts, correct, miscon = mix_question(opts, correct, q.get("misconceptions", {}))   # the right answer is not always the same letter
            ids.append(db.execute(
                "INSERT INTO quiz_questions (topic_id, question, options, correct, explanation, misconceptions, difficulty)"
                " VALUES (?, ?, ?, ?, ?, ?, ?)",
                (topic_id, q["question"], db.dumps(opts), correct, q.get("explanation", ""),
                 db.dumps(miscon), difficulty)))
        except (KeyError, TypeError):
            continue
    if not ids:
        raise LLMError("Gemini did not return usable questions for this topic.")
    return ids


def warm_up(topic_id: int, count: int = 3) -> None:
    """Write test questions ahead of time (best effort) so a voice test does not wait on Gemini.

    Failures are only logged: the live tutor asks for questions again when the test starts.
    """
    try:
        stored = db.one("SELECT COUNT(*) AS n FROM quiz_questions WHERE topic_id = ?", (topic_id,))["n"]
        if stored < count:
            _generate_with_llm(topic_id, count - stored, "Medium")
    except AppError as exc:
        log.warning("Could not pre-write questions for topic %s: %s", topic_id, exc)


def top_up(user_id: int, topic_id: int, need: int, difficulty: str = "Medium") -> bool:
    """Make sure `need` questions this student has never seen exist (best effort: if Gemini is down the old ones are served)."""
    unseen = len(ranked(user_id, topic_id)[1])
    if unseen >= need:
        return False
    try:
        return bool(_generate_with_llm(topic_id, need - unseen, difficulty))
    except LLMError as exc:
        log.warning("Could not write new questions for topic %s: %s", topic_id, exc)
        return False


def generate(user_id: int, topic_id: int, count: int = 5, difficulty: str = "Medium"):
    """POST /api/quiz/generate: questions the student has not met first; Gemini writes new ones when those run short."""
    topic = access.own_topic(user_id, topic_id)   # only the student's own topics: questions are made from their notes
    topped_up = top_up(user_id, topic_id, count, difficulty)
    rows, _ = ranked(user_id, topic_id)
    if not rows:
        raise LLMError("Gemini returned no usable questions for this topic.")
    chosen = rows[:count]
    log_agent(user_id, "quiz", f"Quiz requested for {topic['topic_name']} ({difficulty}, {count})",
              f"Served {len(chosen)} questions", "Gemini generated new questions" if topped_up else "Used stored questions", 0.8)
    return [_public(q, topic["topic_name"]) for q in chosen]


def next_question(user_id: int, topic_id: int = None, exclude=None):
    """Contract for P3: the next question on the weakest (or given) topic, skipping `exclude` ids
    (questions already asked this session). Prefers questions the student has not seen and asks Gemini for
    new ones when none are left. Returns None when no question can be found."""
    exclude = set(exclude or [])
    if topic_id is None:
        w = weakest_topic(user_id)
        if not w:
            return None
        topic_id = w["topic_id"]
    topic = access.find_topic(user_id, topic_id)
    if not topic:
        return None
    rows, unseen = ranked(user_id, topic_id, exclude)
    if not unseen:
        if top_up(user_id, topic_id, len(exclude) + 3):
            rows, unseen = ranked(user_id, topic_id, exclude)
    if not rows:
        return None
    return _public(rows[0], topic["topic_name"])
