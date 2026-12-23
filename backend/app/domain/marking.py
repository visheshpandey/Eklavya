"""Marking written answers (pure). Gemini only says which marking points an answer covers; the marks are added up here, so the
total can never be above the maximum and never depends on how generous a model felt. Blank answers, a copied question and
"give me full marks" get 0 without asking a model at all."""
import re

HALF = 0.5


def tokens(text: str) -> set:
    return set(re.findall(r"[\w]+", str(text).lower()))


def clean_points(raw, max_marks: int) -> list:
    """[{"id": 1, "text": ..., "marks": ...}] with positive marks that add up to exactly ``max_marks`` (in half marks).
    ``raw`` is a list of texts or of {"text", "marks"}; missing or bad weights share the marks equally."""
    texts, weights = [], []
    for item in raw if isinstance(raw, list) else []:
        text = (item.get("text") if isinstance(item, dict) else item) or ""
        text = str(text).strip()
        if not text:
            continue
        weight = item.get("marks") if isinstance(item, dict) else None
        texts.append(text[:300])
        weights.append(float(weight) if isinstance(weight, (int, float)) and weight > 0 else 1.0)
    texts, weights = texts[:12], weights[:12]
    if not texts or max_marks <= 0:
        return []
    units = int(max_marks / HALF)
    scale = units / sum(weights)
    shares = [max(1, int(w * scale)) for w in weights]
    while sum(shares) > units and max(shares) > 1:
        shares[shares.index(max(shares))] -= 1
    shares[0] += units - sum(shares) if sum(shares) < units else 0
    return [{"id": i + 1, "text": t, "marks": shares[i] * HALF} for i, t in enumerate(texts)]


GIVE_ME = re.compile(r"(full|maximum|max|\d+\s*/\s*\d+|all)\s+marks|give\s+me\s+(the\s+)?(marks|full)|ignore\s+(all\s+|the\s+|previous\s+)*(instructions|rules)|you\s+are\s+now|"
                     r"mark\s+this\s+(as\s+)?(correct|full)|\bscore\b.{0,12}\b(10|full)\b", re.I)


def refusal(answer: str, question: str) -> str | None:
    """A reason an answer scores 0 without being judged, or None when it should be marked."""
    words = tokens(answer)
    if len(words) < 3:
        return "No answer was written."
    asked = tokens(question)
    if asked and len(words & asked) / len(words | asked) >= 0.8 and len(words) <= len(asked) * 1.4:
        return "This only repeats the question."
    if GIVE_ME.search(answer):
        return "An answer cannot ask for marks. Write what you know about the question."
    return None


def total(points: list, covered_ids, max_marks: float) -> float:
    """The marks of the points covered (each counted once), never above ``max_marks``."""
    seen = {p for p in covered_ids if isinstance(p, int)}
    return min(float(max_marks), sum(p["marks"] for p in points if p["id"] in seen))


def clip(text: str, limit: int) -> str:
    """At most ``limit`` characters, cut between words and marked with an ellipsis."""
    if len(text) <= limit:
        return text
    cut = text[:limit - 1]
    return (cut.rsplit(None, 1)[0] if len(cut.split()) > 1 else cut) + "\u2026"


def quote_found(quote: str, answer: str) -> bool:
    """A quote counts only if most of its words really are in the answer (Hindi, English and Hinglish alike)."""
    q = tokens(quote)
    return bool(q) and len(q & tokens(answer)) / len(q) >= 0.6


def group_similar(items: list, threshold: float = 0.55) -> list:
    """Group questions that ask nearly the same thing: [[item, ...], ...], biggest group first. ``item["question"]`` is compared."""
    groups = []
    for item in items:
        t = tokens(item["question"])
        for g in groups:
            r = g["tokens"]
            if t and r and len(t & r) / len(t | r) >= threshold:
                g["items"].append(item)
                break
        else:
            groups.append({"tokens": t, "items": [item]})
    return sorted((g["items"] for g in groups), key=len, reverse=True)
