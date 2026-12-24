"""Search everything a student has: notes, flashcards, doubts and lesson notes. Every word typed must be there (a word may be
unfinished: "norm" finds "normal"); what has the words more often comes first."""
from app import db
from app.domain.retrieval import tokenize

LIMIT = 6
MAX_WORDS = 8
SNIPPET = 140


def _words(query: str) -> list:
    text = " ".join(str(query or "").lower().split())[:100]
    return (tokenize(text) or ([text] if len(text) > 1 else []))[:MAX_WORDS]


def _score(words: list, text: str) -> int:
    low = text.lower()
    counts = [low.count(w) for w in words]
    return sum(counts) if counts and all(counts) else 0


def _snippet(words: list, text: str) -> str:
    flat = " ".join(str(text or "").split())
    at = min((i for i in (flat.lower().find(w) for w in words) if i >= 0), default=0)
    start = max(0, at - SNIPPET // 3)
    piece = flat[start:start + SNIPPET]
    return ("…" if start else "") + piece + ("…" if start + SNIPPET < len(flat) else "")


def _best(words: list, rows: list, text_of) -> list:
    scored = [(s, i, row) for i, row in enumerate(rows) if (s := _score(words, text_of(row)))]
    return [row for _, _, row in sorted(scored, key=lambda x: (-x[0], x[1]))[:LIMIT]]


def everything(user_id: int, query: str) -> dict:
    words = _words(query)
    if not words:
        return {"notes": [], "cards": [], "doubts": [], "lessons": []}
    chunks = db.query("SELECT c.text, c.heading, c.topic_id, t.topic_name AS topic, d.file_name AS document FROM chunks c "
                      "JOIN documents d ON d.id = c.document_id LEFT JOIN topics t ON t.id = c.topic_id WHERE d.user_id = ? ORDER BY c.id", (user_id,))
    cards = db.query("SELECT id, topic_id, front, back FROM flashcards WHERE user_id = ? ORDER BY id DESC", (user_id,))
    doubts = db.query("SELECT id, question, answer FROM doubts WHERE user_id = ? ORDER BY id DESC", (user_id,))
    lessons = db.query("SELECT id, title, points, hard, next_step FROM lesson_notes WHERE user_id = ? ORDER BY id DESC", (user_id,))
    lesson_text = lambda r: " ".join([r["title"] or "", *db.loads(r["points"], []), *db.loads(r["hard"], []), r["next_step"] or ""])
    return {
        "notes": [{"topic_id": r["topic_id"], "topic": r["topic"], "document": r["document"], "text": _snippet(words, r["text"])}
                  for r in _best(words, chunks, lambda r: f"{r['heading'] or ''} {r['text'] or ''}")],
        "cards": [{"id": r["id"], "topic_id": r["topic_id"], "front": r["front"], "back": r["back"]}
                  for r in _best(words, cards, lambda r: f"{r['front']} {r['back']}")],
        "doubts": [{"id": r["id"], "question": r["question"]} for r in _best(words, doubts, lambda r: f"{r['question']} {r['answer'] or ''}")],
        "lessons": [{"id": r["id"], "title": r["title"]} for r in _best(words, lessons, lesson_text)],
    }
