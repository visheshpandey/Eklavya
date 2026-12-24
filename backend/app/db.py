"""Database: connection helpers + schema for the PRD tables.

Two engines behind one small API (get_conn / query / one / execute): SQLite (stdlib, a local file; the default for
development and tests) and Postgres (psycopg, used when DATABASE_URL is set; needed on hosts with no persistent disk).
The SQL in the rest of the app is written once, in SQLite style with ``?`` placeholders; the Postgres engine translates it.
Every call takes its own connection, so it is safe to use from FastAPI threads and from the voice WebSocket tasks.
"""
import json
import logging
import re
import sqlite3
import time
from contextlib import contextmanager

from app.config import settings

log = logging.getLogger(__name__)

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, name TEXT, email TEXT,
    preferred_language TEXT DEFAULT 'hinglish',
    daily_study_minutes INTEGER DEFAULT 30, target_exam_date TEXT
);
CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, file_name TEXT,
    uploaded_at TEXT DEFAULT CURRENT_TIMESTAMP, processed_status TEXT DEFAULT 'processed'
);
CREATE TABLE IF NOT EXISTS topics (
    id INTEGER PRIMARY KEY AUTOINCREMENT, document_id INTEGER,
    topic_name TEXT, parent_topic_id INTEGER
);
CREATE TABLE IF NOT EXISTS subjects (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, name TEXT, exam_date TEXT, pattern TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS units (
    id INTEGER PRIMARY KEY AUTOINCREMENT, subject_id INTEGER, position INTEGER DEFAULT 0, name TEXT
);
CREATE TABLE IF NOT EXISTS lesson_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, session_id INTEGER, topic_id INTEGER, title TEXT, points TEXT, hard TEXT,
    next_step TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS papers (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, subject_id INTEGER, title TEXT, year TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS written_questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, topic_id INTEGER, paper_id INTEGER, subject_id INTEGER, topic_hint TEXT,
    question TEXT, marks INTEGER, points TEXT, model_answer TEXT, source TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS written_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, question_id INTEGER, topic_id INTEGER, answer TEXT, via TEXT, score REAL,
    max_marks REAL, covered TEXT, missing TEXT, note TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, kind TEXT, ref_id INTEGER, message TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS revision_sheets (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, subject_id INTEGER, unit_id INTEGER, content TEXT, notes_hash TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS chunks (
    id INTEGER PRIMARY KEY AUTOINCREMENT, document_id INTEGER, topic_id INTEGER,
    heading TEXT, text TEXT, page INTEGER
);
CREATE TABLE IF NOT EXISTS learner_mastery (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, topic_id INTEGER,
    mastery_score REAL DEFAULT 50, confidence_score REAL DEFAULT 0.5,
    last_updated TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(user_id, topic_id)
);
CREATE TABLE IF NOT EXISTS quiz_questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, topic_id INTEGER, question TEXT,
    options TEXT, correct TEXT, explanation TEXT, misconceptions TEXT,
    difficulty TEXT DEFAULT 'Medium'
);
CREATE TABLE IF NOT EXISTS quiz_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, topic_id INTEGER,
    question_id INTEGER, question TEXT, student_answer TEXT, is_correct INTEGER,
    confidence REAL, mastery_before REAL, mastery_after REAL,
    answered_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS misconceptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, topic_id INTEGER,
    misconception_text TEXT, label TEXT, severity TEXT,
    detected_at TEXT DEFAULT CURRENT_TIMESTAMP, resolved INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS study_missions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, topic_id INTEGER,
    mission_title TEXT, reason TEXT, duration_minutes INTEGER, priority TEXT,
    tasks TEXT, status TEXT DEFAULT 'active', created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS agent_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, agent_name TEXT,
    observation TEXT, decision TEXT, action_taken TEXT, confidence REAL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS learner_state (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, topic_id INTEGER,
    confusion REAL, confidence REAL, frustration REAL, note TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS voice_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER,
    started_at TEXT DEFAULT CURRENT_TIMESTAMP, ended_at TEXT, mode TEXT,
    language TEXT, turns INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS transcripts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, session_id INTEGER, role TEXT, text TEXT,
    ts TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS chunk_embeddings (
    chunk_id INTEGER PRIMARY KEY, vector TEXT
);
CREATE TABLE IF NOT EXISTS vivas (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, topic_id INTEGER,
    started_at TEXT DEFAULT CURRENT_TIMESTAMP, finished_at TEXT,
    marks REAL, out_of INTEGER, strengths TEXT, improve TEXT
);
CREATE TABLE IF NOT EXISTS viva_answers (
    id INTEGER PRIMARY KEY AUTOINCREMENT, viva_id INTEGER, question TEXT, answer_summary TEXT,
    mark REAL, feedback TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS debates (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, topic_id INTEGER, motion TEXT,
    tutor_side TEXT, style TEXT, started_at TEXT DEFAULT CURRENT_TIMESTAMP, finished_at TEXT,
    winner TEXT, student_score REAL, tutor_score REAL, strength TEXT, improve TEXT
);
CREATE TABLE IF NOT EXISTS debate_rounds (
    id INTEGER PRIMARY KEY AUTOINCREMENT, debate_id INTEGER, evidence REAL, logic REAL,
    rebuttal REAL, strength REAL, note TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS boards (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, topic_id INTEGER, title TEXT, kind TEXT, data TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS flashcards (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, topic_id INTEGER, front TEXT, back TEXT,
    source TEXT DEFAULT 'notes', created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS mastery_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, topic_id INTEGER, source TEXT,
    mastery_before REAL, mastery_after REAL, delta REAL, at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, easier TEXT, trust TEXT, rating INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS ask_timings (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, ms INTEGER, fallback INTEGER DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS password_resets (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, token_hash TEXT, expires_at TEXT, used INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, endpoint TEXT UNIQUE, p256dh TEXT, auth TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS doubts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, question TEXT, answer TEXT, follow_up TEXT, topic TEXT,
    grounded INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS mock_exams (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, minutes INTEGER, total INTEGER, correct INTEGER,
    started_at TEXT DEFAULT CURRENT_TIMESTAMP, finished_at TEXT, seconds INTEGER
);
CREATE TABLE IF NOT EXISTS mock_exam_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT, exam_id INTEGER, position INTEGER, question_id INTEGER, topic_id INTEGER,
    topic TEXT, question TEXT, answer TEXT, correct TEXT, is_correct INTEGER
);
CREATE TABLE IF NOT EXISTS study_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, code TEXT UNIQUE, owner_id INTEGER,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS group_members (
    id INTEGER PRIMARY KEY AUTOINCREMENT, group_id INTEGER, user_id INTEGER,
    joined_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(group_id, user_id)
);
CREATE TABLE IF NOT EXISTS group_documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT, group_id INTEGER, document_id INTEGER, shared_by INTEGER,
    shared_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(group_id, document_id)
);
CREATE TABLE IF NOT EXISTS challenges (
    id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE, user_id INTEGER, topic TEXT, questions TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS challenge_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, challenge_id INTEGER, user_id INTEGER, correct INTEGER, total INTEGER,
    seconds INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(challenge_id, user_id)
);
CREATE TABLE IF NOT EXISTS twins (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, topic_id INTEGER, answer TEXT, planted TEXT, common INTEGER,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS cases (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, topic_id INTEGER, story TEXT, chat TEXT, met TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, finished_at TEXT
);
CREATE TABLE IF NOT EXISTS study_times (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, subject_id INTEGER, topic_id INTEGER, kind TEXT,
    started_at TEXT, ended_at TEXT, client_id TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
"""

# Columns added after the first release: (table, column, type). init_db adds any that an older database lacks.
MIGRATIONS = (
    ("documents", "subject_id", "INTEGER"),           # the subject (a course) this file belongs to; files of one subject share one topic list
    ("topics", "unit_id", "INTEGER"),                 # the unit of the subject this topic sits in (NULL = not in a unit)
    ("users", "course", "TEXT"),                      # e.g. "B.Tech CSE"
    ("users", "semester", "TEXT"),
    ("users", "field", "TEXT"),                       # a key of domain/fields.FIELDS; NULL = guessed from the course
    ("users", "likes", "TEXT"),                       # something they enjoy, for examples
    ("boards", "session_id", "INTEGER"),
    ("voice_sessions", "study_mode", "TEXT"),
    ("voice_sessions", "topic_id", "INTEGER"),
    ("users", "plan_snapshot", "TEXT"),               # the plan the planner agent last built (JSON), to see which days were missed
    ("users", "guest_since", "TEXT"),                 # set for a private guest (one per browser), so old ones can be cleared
    ("users", "password_hash", "TEXT"),
    ("users", "google_sub", "TEXT"),                  # Google account id, for "Sign in with Google"
    ("users", "created_at", "TEXT"),                  # when the account was made (UTC); empty for accounts made before this was kept
    ("users", "remind_push", "INTEGER"),              # daily reminder channels (NULL/0 = off)
    ("users", "remind_email", "INTEGER"),
    ("users", "last_reminded_on", "TEXT"),            # YYYY-MM-DD, so a reminder goes out at most once a day
    ("flashcards", "box", "INTEGER"),                 # review step: 0 = new or forgotten, higher = known for longer
    ("flashcards", "due_on", "TEXT"),                 # YYYY-MM-DD the card comes back; NULL = due now
    ("flashcards", "reviewed_at", "TEXT"),
    ("misconceptions", "question_id", "INTEGER"),   # the question the mistake was made on (flashcards from mistakes)
    ("documents", "copied_from", "INTEGER"),          # notes added from a study group: the original document
    ("documents", "source_kind", "TEXT"),             # pdf | text | photo | link | youtube (the little icon next to a source)
    ("documents", "source_url", "TEXT"),              # the normalised address of an imported link, so the same page is never added twice
    ("users", "study_goal_minutes", "INTEGER"),       # the study timer's daily target (the exam planner keeps daily_study_minutes)
    ("users", "studying_since", "TEXT"),              # the timer is running since then (UTC), for "studying now" in groups
    ("group_members", "share_hours", "INTEGER"),      # this member shows their study time to the group (NULL/0 = no)
    ("misconceptions", "resolved_at", "TEXT"),        # when a mistake was cleared, for the weekly report
)


PG = bool(settings.database_url)

# ---------------------------------------------------------------- Postgres engine
_NOW = "to_char(timezone('utc', now()), 'YYYY-MM-DD HH24:MI:SS')"   # the same text format SQLite's CURRENT_TIMESTAMP gives
_pool = None
SLOW_CONNECTION_SECONDS = 2


def _get_pool():
    global _pool
    if _pool is None:
        from psycopg.rows import dict_row
        from psycopg_pool import ConnectionPool
        kwargs = {"row_factory": dict_row, "prepare_threshold": None}   # no prepared statements: the Neon pooler does not keep them
        if settings.db_schema:
            kwargs["options"] = f"-c search_path={settings.db_schema}"
        _pool = ConnectionPool(settings.database_url, kwargs=kwargs, min_size=1, max_size=8, open=False,
                               check=ConnectionPool.check_connection)   # Neon closes idle connections: test one before handing it out
        _pool.open(wait=True, timeout=30)
    return _pool


def _pg_sql(sql, returning=True):
    """SQLite-style statement -> Postgres: ? placeholders, OR IGNORE/REPLACE, timestamps, and RETURNING id for inserts."""
    sql = re.sub(r"'[^']*'|\?", lambda m: "%s" if m[0] == "?" else m[0], sql.replace("%", "%%")).replace("CURRENT_TIMESTAMP", _NOW)   # a ? inside quoted text stays
    if re.match(r"\s*INSERT OR REPLACE INTO chunk_embeddings", sql):
        return sql.replace("INSERT OR REPLACE INTO", "INSERT INTO", 1) + " ON CONFLICT (chunk_id) DO UPDATE SET vector = EXCLUDED.vector"
    ignore = bool(re.match(r"\s*INSERT OR IGNORE", sql))
    if ignore:
        sql = sql.replace("INSERT OR IGNORE INTO", "INSERT INTO", 1) + " ON CONFLICT DO NOTHING"
    if returning and re.match(r"\s*INSERT INTO (?!chunk_embeddings)", sql):
        sql += " RETURNING id"
    return sql


def _pg_args(args):
    return tuple(int(a) if isinstance(a, bool) else a for a in args)   # SQLite stores True as 1; Postgres would reject it for an integer column


class _PgCursor:
    def __init__(self, cursor, sql):
        self._cursor = cursor
        self.lastrowid = None
        if cursor.description and sql.rstrip().endswith("RETURNING id"):
            row = cursor.fetchone()
            self.lastrowid = row["id"] if row else None

    rowcount = property(lambda self: self._cursor.rowcount)

    def fetchall(self):
        return self._cursor.fetchall() if self._cursor.description else []

    def fetchone(self):
        return self._cursor.fetchone() if self._cursor.description else None

    def __iter__(self):
        return iter(self.fetchall())


class _PgConn:
    def __init__(self, conn):
        self._conn = conn

    def execute(self, sql, args=()):
        sql = _pg_sql(sql)
        return _PgCursor(self._conn.execute(sql, _pg_args(args)), sql)

    def executemany(self, sql, rows):
        with self._conn.cursor() as cursor:
            cursor.executemany(_pg_sql(sql, returning=False), [_pg_args(r) for r in rows])

    def executescript(self, script):
        for statement in script.split(";"):
            if statement.strip():
                self._conn.execute(statement)


def _pg_schema(script):
    script = re.sub(r"\bid INTEGER PRIMARY KEY AUTOINCREMENT", "id SERIAL PRIMARY KEY", script)
    script = re.sub(r"\bid INTEGER PRIMARY KEY,", "id SERIAL PRIMARY KEY,", script)     # users: SQLite numbers these by itself
    return script.replace(" REAL", " DOUBLE PRECISION").replace("CURRENT_TIMESTAMP", _NOW.join(("(", ")")))


# ---------------------------------------------------------------- shared helpers
@contextmanager
def get_conn():
    """Open a connection, commit on success, roll back (and log) on any error, always close/return it."""
    if PG:
        try:
            asked = time.monotonic()
            with _get_pool().connection() as conn:
                waited = time.monotonic() - asked
                if waited > SLOW_CONNECTION_SECONDS:   # tells a slow database apart from a slow model in the server log
                    log.warning("Waited %.1f s for a database connection", waited)
                yield _PgConn(conn)
        except Exception:
            log.exception("Database operation failed; rolled back")
            raise
        return
    settings.db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(settings.db_path, timeout=30)   # wait for a busy database instead of failing after 5 s
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        log.exception("Database operation failed; rolled back")
        raise
    finally:
        conn.close()


def init_db():
    with get_conn() as c:
        if PG:
            if settings.db_schema:
                c.executescript(f"CREATE SCHEMA IF NOT EXISTS {settings.db_schema}")
            c.executescript(_pg_schema(SCHEMA))
            for table, column, kind in MIGRATIONS:
                c.execute(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {column} {kind}")
        else:
            c.execute("PRAGMA journal_mode=WAL")   # readers and a writer no longer block each other (voice calls write while pages load)
            c.executescript(SCHEMA)
            for table, column, kind in MIGRATIONS:
                existing = {row[1] for row in c.execute(f"PRAGMA table_info({table})")}
                if column not in existing:
                    c.execute(f"ALTER TABLE {table} ADD COLUMN {column} {kind}")
        c.execute("CREATE UNIQUE INDEX IF NOT EXISTS ux_users_email ON users(email)")   # NULL emails (the demo student) never collide
        c.execute("CREATE UNIQUE INDEX IF NOT EXISTS ux_study_times_client ON study_times(user_id, client_id)")   # a stretch is saved once
        c.execute("CREATE INDEX IF NOT EXISTS ix_study_times_user ON study_times(user_id, started_at)")
    ensure_user(settings.demo_user_id)   # reserve the demo id so a new account can never be given it
    if PG:   # the demo row was inserted with an explicit id: move the sequence past it
        with get_conn() as c:
            c.execute("SELECT setval(pg_get_serial_sequence('users', 'id'), (SELECT MAX(id) FROM users))")


def query(sql, args=()):
    with get_conn() as c:
        return [dict(r) for r in c.execute(sql, args).fetchall()]


def one(sql, args=()):
    rows = query(sql, args)
    return rows[0] if rows else None


def execute(sql, args=()):
    """Run a write and return the new row id."""
    with get_conn() as c:
        return c.execute(sql, args).lastrowid


def is_guest(user_id) -> bool:
    """The shared demo student or a private guest: no real account behind this id."""
    if user_id == settings.demo_user_id:
        return True
    row = one("SELECT guest_since FROM users WHERE id = ?", (user_id,))
    return bool(row and row["guest_since"])


def ensure_user(user_id, name="Demo Student"):
    if not one("SELECT id FROM users WHERE id = ?", (user_id,)):
        execute("INSERT INTO users (id, name) VALUES (?, ?)", (user_id, name))


def save_learner_state(user_id, topic_id, confusion, confidence, frustration, note=""):
    """Store one tone reading from the live tutor (report_learner_state tool)."""
    return execute(
        "INSERT INTO learner_state (user_id, topic_id, confusion, confidence, frustration, note)"
        " VALUES (?, ?, ?, ?, ?, ?)",
        (user_id, topic_id, confusion, confidence, frustration, note),
    )


def latest_confidence(user_id, default=0.5):
    row = one("SELECT confidence FROM learner_state WHERE user_id = ? ORDER BY id DESC LIMIT 1", (user_id,))
    return row["confidence"] if row and row["confidence"] is not None else default


def dumps(obj):
    return json.dumps(obj, ensure_ascii=False)


def loads(s, default=None):
    try:
        return json.loads(s) if s else default
    except (TypeError, ValueError):
        return default
