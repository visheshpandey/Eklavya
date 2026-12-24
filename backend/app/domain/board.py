"""Whiteboard cards the live tutor shows while it talks (pure: no network, no database).

The model calls the ``show_board`` tool with loose arguments; ``clean_board`` turns them into one small,
safe card for the browser, or raises ``ValueError`` with a message the model can act on.

Kinds:
  formula  a formula in big type (``formula``), optional "where" lines (``items``) and a worked ``result``
  steps    numbered steps (``items``); ``highlight`` (1-based) marks the step being spoken
  table    ``headers`` plus ``rows``; each row is one string with cells separated by "|"
  flow     boxes joined by arrows, one per ``items`` line
  timeline ``rows`` of "when | what happened", in order
  graph    a line graph: ``headers`` [x name, y name] and ``rows`` of "x | y" (y a number)
"""
import math

KINDS = ("formula", "steps", "table", "flow", "timeline", "graph")
MAX_TITLE = 80
MAX_TEXT = 160        # one formula, step, line or result
MAX_ITEMS = 8
MAX_COLUMNS = 5
MAX_ROWS = 8
MAX_CELL = 60
MAX_POINTS = 12


def _text(value, limit: int) -> str:
    """One line of plain text: whitespace collapsed, cut to `limit` characters with an ellipsis."""
    text = " ".join(str("" if value is None else value).split())   # keep a numeric 0
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _cells(value) -> list:
    """Table cells from a row the model sent as "a | b | c" or (against the schema) as a list."""
    return value if isinstance(value, (list, tuple)) else str(value).split("|")


def _lines(values, limit: int, count: int) -> list:
    if isinstance(values, str):
        values = [values]
    return [line for line in (_text(v, limit) for v in (values or [])[:count]) if line]


def _raw_rows(args: dict, limit: int = MAX_ROWS) -> list:
    rows = args.get("rows") or []
    if isinstance(rows, str):      # a single row sent as a string, not a list of rows
        rows = [line for line in rows.splitlines() if line.strip()]
    return list(rows)[:limit]


def clean_board(args: dict) -> dict:
    kind = str(args.get("kind", "")).strip().lower()
    if kind not in KINDS:
        raise ValueError(f"kind must be one of {', '.join(KINDS)}")
    title = _text(args.get("title"), MAX_TITLE)
    if not title:
        raise ValueError("title is required")
    board = {"kind": kind, "title": title}

    if kind == "formula":
        formula = _text(args.get("formula"), MAX_TEXT)
        if not formula:
            raise ValueError("a formula board needs formula")
        board["formula"] = formula
        board["items"] = _lines(args.get("items"), MAX_TEXT, MAX_ITEMS)
        board["result"] = _text(args.get("result"), MAX_TEXT)

    elif kind == "steps":
        items = _lines(args.get("items"), MAX_TEXT, MAX_ITEMS)
        if not items:
            raise ValueError("a steps board needs items")
        board["items"] = items
        try:
            highlight = int(args.get("highlight") or 0)
        except (TypeError, ValueError):
            highlight = 0
        board["highlight"] = highlight if 1 <= highlight <= len(items) else 0

    elif kind == "flow":
        items = _lines(args.get("items"), MAX_CELL * 2, MAX_ITEMS)
        if len(items) < 2:
            raise ValueError("a flow board needs at least two items, in order")
        board["items"] = items

    elif kind == "timeline":
        rows = [r[:2] for r in ([_text(c, MAX_CELL * 2) for c in _cells(raw)] for raw in _raw_rows(args)) if len(r) >= 2 and r[0] and r[1]]
        if not rows:
            raise ValueError('a timeline board needs rows like "1857 | The revolt"')
        board["rows"] = rows

    elif kind == "graph":
        raw_headers = args.get("headers") or []
        headers = [_text(h, MAX_CELL) for h in (raw_headers.split("|") if isinstance(raw_headers, str) else raw_headers)[:2]]
        points = []
        for raw in _raw_rows(args, MAX_POINTS):
            cells = _cells(raw)
            try:
                value = float(str(cells[1]).replace(",", "").strip())
            except (IndexError, ValueError):
                continue
            if math.isfinite(value):
                points.append([_text(cells[0], 16), value])
        if len(points) < 2:
            raise ValueError('a graph board needs at least two rows like "2 | 4", the second a number')
        board["headers"], board["points"] = (headers + ["", ""])[:2], points

    else:  # table
        raw_headers = args.get("headers") or []
        if isinstance(raw_headers, str):   # one "a | b | c" line instead of a list
            raw_headers = raw_headers.split("|")
        headers = [_text(h, MAX_CELL) for h in raw_headers[:MAX_COLUMNS]]
        if not any(headers):   # an empty corner cell is fine; all-empty is not
            raise ValueError("a table board needs headers")
        rows = []
        for raw in _raw_rows(args):
            cells = [_text(c, MAX_CELL) for c in _cells(raw)][: len(headers)]
            if any(cells):
                rows.append(cells + [""] * (len(headers) - len(cells)))
        if not rows:
            raise ValueError("a table board needs rows, cells separated by |")
        board["headers"], board["rows"] = headers, rows

    return board
