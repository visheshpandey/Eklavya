"""Misconception taxonomy shared by quiz generation and diagnosis.

The labels are the fixed vocabulary Gemini must choose from (see ``prompts/misconception_taxonomy.md``).
"""

LABELS = (
    "mixed_terms",
    "reversed_relation",
    "rule_outside_limits",
    "missed_condition",
    "wrong_order",
    "calculation_slip",
    "guess_or_unknown",
)
UNKNOWN_LABEL = "guess_or_unknown"
DEFAULT_STORED_LABEL = "mixed_terms"
# names used before Eklavya was for every subject: saved questions still carry them
OLD_NAMES = {"definition_mixup": "mixed_terms", "condition_vs_prediction": "mixed_terms", "formula_inversion": "reversed_relation",
             "scope_overgeneralization": "rule_outside_limits", "calculation_error": "calculation_slip"}


def normalize(label: str | None, default: str = UNKNOWN_LABEL) -> str:
    """Return ``label`` (an old name becomes its new one) if it is part of the taxonomy, otherwise ``default``."""
    label = OLD_NAMES.get(label, label)
    return label if label in LABELS else default
