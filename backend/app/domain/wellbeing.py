"""First-person words about ending one's own life, in English, Hinglish and Hindi (pure). A course question about suicide
("why does the law no longer punish it?") does not match: the words must be about the speaker."""
import re

_PATTERNS = [
    r"\b(i (want|wanna|wish|am going|'m going|plan|will|might) (to )?(die|kill myself|end (my life|it all)))\b",
    r"\b(kill myself|killing myself|end my (own )?life|take my (own )?life)\b",
    r"\bi (do not|don't|dont) want to (live|be alive)\b",
    r"\bi( am|'m|m| feel| have been)( feeling)? suicidal\b",
    r"\b(hurt|harm|cut)(ting)? myself (on purpose|again)\b|\bi (want to|wanna) (hurt|harm|cut) myself\b",
    r"\b(mar ?jana|marna|mar jaana) (chaht[ai]|hai mujhe)\b|\b(mujhe )?mar jana hai\b",
    r"\b(jeene|jine) ka (mann?|dil) (nahi|nahin|nhi)\b|\b(jeena|jina) (nahi|nahin|nhi) chaht[ai]\b",
    r"\b(khudkushi|khud ?khushi|aatmahatya|suicide) (kar ?(lu|loon|lun|lunga|lungi|raha|rahi)|karna chaht[ai])",
    r"\bapni jaan (de|le) (du|doon|dun|dunga|dungi|dena chaht[ai])",
    r"(मरना चाहत[ाी]|मर जाना चाहत[ाी]|जीना नहीं चाहत[ाी]|जीने का मन नहीं|आत्महत्या कर(ना चाहत[ाी]| ल[ूेउ])|खुदकुशी कर(ना चाहत[ाी]| ल[ूेउ])|अपनी जान दे)",
]
_FIND = re.compile("|".join(f"(?:{p})" for p in _PATTERNS), re.IGNORECASE)

HELPLINES = [{"name": "Tele MANAS", "number": "14416"}, {"name": "Childline", "number": "1098"}, {"name": "Emergency", "number": "112"}]
MESSAGES = {
    "english": "I'm really glad you said it. You do not have to carry this alone. Please call one of these now, or tell someone near you whom you trust.",
    "hindi": "अच्छा हुआ कि आपने कहा। यह आपको अकेले नहीं उठाना है। अभी इनमें से किसी नंबर पर कॉल करें, या पास के किसी भरोसेमंद इंसान को बताएँ।",
    "hinglish": "Achha hua ki aapne kaha. Yeh aapko akele nahi uthana hai. Abhi inmein se kisi number par call karein, ya paas ke kisi bharosemand insaan ko batayein.",
}


def at_risk(text: str) -> bool:
    return bool(_FIND.search(" ".join(str(text or "").replace("\u2019", "'").split())))


def card(language: str) -> dict:
    return {"message": MESSAGES.get(language, MESSAGES["hinglish"]), "helplines": HELPLINES}
