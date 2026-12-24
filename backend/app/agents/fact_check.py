"""A second reader that looks for lines that are wrong although nobody meant them to be."""
from app.ai.gemini import llm_json

SYSTEM = "You check statements against a student's notes and standard knowledge. Return JSON only."


def wrong_lines(topic: str, notes: str, lines: list) -> set:
    """The positions of the lines that are factually wrong. ``lines`` = {position: text}."""
    if not lines:
        return set()
    listing = "\n".join(f"{i}. {text}" for i, text in lines)
    data = llm_json(SYSTEM, f"""Topic: {topic}
Which of these numbered lines state something factually wrong? A line that is only short, simple or incomplete is not wrong.
Lines:
{listing}

Notes (they may cover only part of the topic):
{notes or '(none)'}

Return JSON {{"wrong": [numbers of the wrong lines, or an empty list]}}""", temperature=0.0)
    wrong = data.get("wrong") if isinstance(data, dict) else data
    out = set()
    for value in wrong if isinstance(wrong, list) else []:
        try:
            out.add(int(value))
        except (TypeError, ValueError):
            continue
    return out & {i for i, _ in lines}
