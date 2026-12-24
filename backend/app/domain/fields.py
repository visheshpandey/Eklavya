"""What Eklavya needs to know about a field of study: how its exams ask, and topics to start with. Pure; the typed course always
decides the level, this only decides the style."""
import re

FIELDS = {
    "engineering": {"name": "engineering and computers", "style": "worked numericals, code output and design choices",
                    "examples": ("Deadlock", "Binary search", "Ohm's law")},
    "medicine": {"name": "medicine and health", "style": "short patient cases, mechanisms and next steps",
                 "examples": ("Krebs cycle", "Anaemia", "Cardiac cycle")},
    "law": {"name": "law", "style": "apply a section or a principle to a short set of facts",
            "examples": ("Article 21", "Contract: offer and acceptance", "Negligence")},
    "commerce": {"name": "commerce and management", "style": "worked accounts sums and short business situations",
                 "examples": ("GST", "Depreciation", "Law of demand")},
    "science": {"name": "science", "style": "numericals, reasoning from a setup and what an experiment shows",
                "examples": ("Photosynthesis", "Newton's laws", "Mole concept")},
    "arts": {"name": "arts and humanities", "style": "causes and effects, comparing views and statement questions",
             "examples": ("Revolt of 1857", "Fundamental rights", "Social stratification")},
    "languages": {"name": "languages and literature", "style": "usage in a sentence, meaning in context and questions on a passage",
                  "examples": ("Active and passive voice", "Figures of speech", "Sandhi")},
    "government": {"name": "government exams", "style": "statement questions (which of these are correct) and match the pairs",
                   "examples": ("Panchayati Raj", "Monsoon", "Union budget")},
    "other": {"name": "their own course", "style": "questions in the way this course is usually examined", "examples": ()},
}
# the first pattern that matches wins: "BA LLB" is law, "BSc Nursing" is medicine, "B.Com" is commerce, not science or arts
_GUESS = (
    ("government", r"upsc|ssc|civil service|ias\b|banking exam|ibps|railway exam|state psc|government exam"),
    ("law", r"\bll\.?b|\bll\.?m|\blaw\b|judiciary"),
    ("medicine", r"mbbs|\bbds\b|nursing|pharm|bams|bhms|physiotherapy|\bneet\b|medic|dental|veterinary"),
    ("commerce", r"b\.? ?com|m\.? ?com|commerce|\bbba\b|\bmba\b|account|\bca\b|management|economics"),
    ("engineering", r"b\.? ?tech|m\.? ?tech|b\.?e\b|engineer|\bbca\b|\bmca\b|computer|\bcse\b|\bit\b|diploma|polytechnic|\bjee\b"),
    ("languages", r"literature|english hons|hindi hons|sanskrit|linguistic|language"),
    ("science", r"b\.? ?sc|m\.? ?sc|science|physics|chemistry|biology|math|\bpcm\b|\bpcb\b"),
    ("arts", r"\bb\.?a\b|\bm\.?a\b|arts|humanities|history|political|sociology|psychology|geography"),
)


def guess_field(course: str) -> str | None:
    text = str(course or "").lower()
    return next((key for key, pattern in _GUESS if re.search(pattern, text)), None) if text.strip() else None
