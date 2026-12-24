# Eklavya: end-to-end project guide

Snapshot: **2026-12-21**, study timer, study record and Rounds 2 to 4 added **2026-12-24** (section 12B). This is the one document to read first. It covers what the product does, how the system is built, how
it is deployed and tested, how to run it, what state it is in, and what is still open. It links to the deeper documents where
those already hold the detail (request and response shapes, voice protocol, product requirements).

Written for: a new engineer, a reviewer or a judge who needs the whole picture without reading the code first.

---

## 0. Read this first: open issues

1. **The login-token key is no longer in git (fixed 2026-12-21).** `backend/data/.auth_secret` had been public in the repository since
   commit `06a0911`. It is now untracked and listed in `.gitignore`. Production was never signing with it: Render uses its own
   `AUTH_SECRET` (checked on 2026-12-21 by testing a token from the live server against the repository key: no match). The old value
   stays in git history, which is harmless while nothing uses it; never reuse it anywhere.
2. **The frontend is React only** (switched 2026-12-13, committed 2026-12-21). `index.html`, `admin.html` and `live.html` are Vite
   pages; the old hand-built DOM app and `serve.py` are deleted. Run it with `npm run dev`. Section 6 describes it.
3. **Next work is decided.** Section 12A lists what was chosen on 2026-12-21 (fixes that stop students leaving, subjects and exam
   dates, written exam practice, a tutor that remembers, a night-before-the-exam mode) and what is saved for later.
4. **Old handoff is partly stale.** `docs/PROJECT_HANDOFF.md` (2026-11-02) was the previous full handoff. Its API shapes, voice protocol,
   data model and gotchas are copied into Appendix A of this file. Its test counts, React status and deployment details are out of
   date; this document supersedes it for those.

---

## 1. What the product is

**Eklavya is a voice-first study mentor for students in India, of any field.** A student uploads their own notes (PDF, text, a photo of a
page, a YouTube video or a web article). Eklavya splits them into topics, then teaches a chosen topic out loud, in English, Hindi or
Hinglish, while drawing on a whiteboard. It tests the student by voice, names the specific misconception behind a wrong answer,
tracks mastery per topic, and plans what to revise next.

Everything the AI produces is grounded in the student's own notes. Google Gemini is the only AI provider (text, Live voice and
embeddings). There is no fallback model and no canned content: if Gemini fails, the student sees a plain error.

### 1.1 What a student can do

| Area | Features |
|---|---|
| **Notes** | Upload several PDF or text files; scanned PDFs and photos are read by Gemini; import a YouTube video or web article; "demo notes" sample; remove a document (with its progress); rename a file or a topic, or remove one topic (its notes stay). |
| **Study room (voice)** | Learn, test, revise, viva, debate and free conversation. Barge-in, live captions, a whiteboard of formulas, steps and tables, photo during a call, dropped-call recovery. Two personalities: mentor (calm) and senior (upbeat). |
| **Ask** | Typed questions answered from the notes, with the passages used shown and highlighted. Each question is saved as a searchable "doubt". |
| **Today** | Streak, topics due for revision, today's three-step route, cards due, last session. |
| **Study timer** | Start, pause, stop, by subject and topic: a stopwatch or focus rounds (25+5, 50+10) with a bell, a full-screen clock, rain or soft noise, and a small clock on every page. Works without internet. Today and this week with a daily target; 3 quick questions after a sitting; time can be added or corrected by hand. |
| **Study record** (Progress) | A diary by day and a weekly report that puts hours next to what improved, to share as a picture or talk through with the voice tutor. In a group, friends see each other's hours only if each one turns it on. |
| **Any field** | The course or class (and a chosen field) sets the level, question style and examples; no notes are needed, a typed topic is enough; photo of a doubt; a hint first for exercises; written answers of 1 to 20 marks and "Like my paper"; flow, timeline and graph boards. |
| **Safety** | First-person words about self-harm show helplines (Tele MANAS 14416, Childline 1098, 112) in Ask and in voice, and are not saved. |
| **Search** | The command menu also looks inside notes, cards, doubts and lesson notes (every typed word must be there). |
| **Settings** | One page, for guests too: name, course or class, year, language, tutor, theme, sound, daily target, account and reminders, download my data; a guest can delete everything at once. |
| **Help and terms** | `help.html` and `terms.html` beside the privacy page, in English and Hindi. |
| **Exam planner** | Exam date and minutes per day give a day-by-day plan; the plan re-adjusts when days are missed. |
| **Progress** | Mastery per topic, mastery over time, misconceptions (open and fixed), recent answers, "why the tutor did that" log, concept map of linked topics, badges. |
| **Flashcards** | Made from notes and from the student's own mistakes; spaced repetition with Leitner boxes; a practice mock round that does not change the schedule. A student can write, fix and delete cards; those stay when cards are made again. |
| **Mock exam** | Timed paper across all topics, weakest topics first; scored per topic; history. |
| **Study groups** | 6-letter join code, share notes into a friend's library, weekly points leaderboard. |
| **Challenges** | Five questions on one topic, shared by code; one try each. |
| **Accounts** | Email and password, Google sign-in, forgot and reset password, change password, delete account, or try the demo as a private guest. |
| **Reminders** | Daily study reminders by web push and email. |
| **Platform** | Installable web app (manifest and service worker), English and Hindi interface, light and dark themes, keyboard shortcuts, command menu (Ctrl+K). |

### 1.2 Who it is for and why it exists

Students study from their own notes and syllabus PDFs with no personal tutor. A general chatbot answers from the whole internet,
cannot show where in *your* notes an answer came from, and does not track what you keep getting wrong. Most tools ignore Hinglish.
Eklavya's design goal: the voice call must feel like talking to a person, not like using a chatbot.

---

## 2. System at a glance

```mermaid
flowchart LR
  subgraph Browser
    UI["Frontend: React app (Vite build)"]
    MIC["Microphone + speaker (AudioWorklet)"]
  end
  UI -- "REST/JSON (Bearer token)" --> API["FastAPI backend (Render)"]
  MIC -- "WebSocket /ws/voice (PCM audio)" --> API
  API -- "Gemini Live (speech in/out, tools)" --> GL["Gemini Live"]
  API -- "Gemini text (JSON mode), vision" --> GT["Gemini text"]
  API -- "embeddings (note search)" --> GE["Gemini embeddings"]
  API --> DB[("Neon Postgres in production; SQLite locally")]
  CRON["GitHub Actions: daily reminders, keep-awake"] -- "X-Cron-Secret" --> API
  API -- "web push / SMTP" --> OUT["Browsers, email"]
```

Key properties:
* **The browser never holds an AI key.** Gemini is called only from the backend. The Live voice session is proxied through the backend, so tools and logs stay server-side.
* **Layered backend:** `api` (thin HTTP and WebSocket) → `services` and `agents` (orchestration and learning logic) → `domain` (pure rules, no network) with `db` and `ai` (Gemini) below. Dependencies point only downwards.
* **The frontend is replaceable.** Its data contract is the REST API and the WebSocket protocol. The React port reuses the store, controllers and services of the current frontend.

---

## 2A. Architecture in detail

This section is the architecture reference: every runtime part, how they talk, the main request paths, the data model and the
decisions behind them. Diagrams use Mermaid and render on GitHub and in most Markdown viewers.

### 2A.1 Context: who uses the system and what it depends on

```mermaid
flowchart TB
  S["Student (phone or laptop)"]
  O["Owner (admin page)"]
  V["Visitor or judge (demo guest)"]
  S & V --> FE["Frontend: static web app (Vercel)"]
  O --> ADM["admin.html and /api/admin/* (ADMIN_KEY)"]
  FE --> BE["Backend API: FastAPI (Render)"]
  ADM --> BE
  BE --> GEM["Google Gemini: text JSON, vision, Live voice, embeddings"]
  BE --> PG[("Neon Postgres, SQLite locally")]
  BE --> GOOG["Google sign-in (token check)"]
  BE --> SMTP["Gmail SMTP: reset links, reminders"]
  BE --> PUSH["Browser push services (VAPID)"]
  BE --> WEB["Web pages and YouTube (only when a student imports a link)"]
  GH["GitHub Actions"] -->|"daily reminders, optional keep-awake"| BE
  SIM["Simli (optional avatar)"] -.-> FE
```

| External system | Used for | If it fails |
|---|---|---|
| Google Gemini | tutoring text, grading, misconception labels, reading scanned PDFs and photos, watching YouTube, Live voice, note embeddings | a clear error (502, `llm_unavailable`); Ask still returns the cited passage |
| Neon Postgres | all data in production | the server cannot start when `DATABASE_URL` is set and the database is unreachable |
| Google sign-in | verifying the sign-in token | the button is hidden when `GOOGLE_CLIENT_ID` is not set |
| Gmail SMTP | password reset, email reminders | the feature is off until `SMTP_*` is set |
| Web push (VAPID) | push reminders | the feature is off until the `VAPID_*` keys are set |
| GitHub Actions | daily reminder trigger, keep-awake pings, CI | jobs fail visibly in Actions |
| Simli | optional photoreal avatar | the drawn avatar is used |

### 2A.2 Deployment view

```mermaid
flowchart LR
  subgraph Dev["Developer machine"]
    DEVFE["frontend: npm run dev (Vite, port 3000)"]
    DEVBE["backend: python main.py (SQLite file)"]
  end
  subgraph Prod["Production"]
    subgraph VC["Vercel"]
      STATIC["static files, vercel.json headers (CSP, caching)"]
      SRVLESS["api/simli-session.js (serverless)"]
    end
    subgraph RD["Render (Singapore, free plan)"]
      UV["uvicorn main:app, WebSocket keepalive 20 s / 60 s"]
    end
    NEON[("Neon Postgres")]
  end
  GHA["GitHub Actions: ci.yml, reminders.yml, keep-awake.yml"]
  Browser["Browser"] --> STATIC
  Browser -->|"REST and WebSocket"| UV
  UV --> NEON
  GHA --> UV
  DEVFE --> DEVBE
```

Deploy paths: Vercel is deployed by hand with the CLI from `frontend/`; Render deploys on every push to `main` using `render.yaml`.
`frontend/config.js` picks the backend address by hostname: localhost uses the local port, anything else uses the Render URL.

### 2A.3 Backend components and layers

```mermaid
flowchart TB
  subgraph API["api: HTTP and WebSocket, thin"]
    R["routes: documents, quiz, tutor, dashboard, today, plan, flashcards, mock_exam, groups, challenges, auth, reminders, live, admin, feedback, demo, voice_ws"]
    SCH["schemas.py: request validation"]
    LIM["limits.py: per-student rate limit"]
  end
  subgraph SVC["services and agents: orchestration and learning"]
    AG["agents: quiz, evaluation, misconception, study_mission, flashcards, mock_exam, document_intelligence, voice_tutor, logger"]
    SV["services: dashboard, today, study_plan, plan_agent, search, documents, links, groups, challenges, reminders, mailer, rate_limit, voice_limit, usage, guests, admin_export, live_stats"]
  end
  subgraph DOM["domain: pure rules, no I/O"]
    D["mastery, revision, retrieval (BM25), concept_map, streak, planner, scoring, board, misconceptions, echo, language_check, prompt_guard, pdf, titles, badges, quizmix, replan"]
  end
  subgraph AI["ai: the only code that calls Gemini"]
    G["gemini.py: call_llm_json, llm_json, read_image, read_pdf, read_video"]
    E["embeddings.py: vectors for note search"]
    L["live.py: Gemini Live session, system prompt, reconnect"]
    T["tools.py: tools the tutor may call, run on the server"]
    P["prompts.py: loads app/prompts/*.md"]
  end
  subgraph DATA["data and cross-cutting"]
    DB["db.py: schema, SQLite or Postgres, helpers"]
    CFG["config.py: settings (the only environment reader)"]
    ERR["errors.py: error classes and handlers"]
    AUTH["auth.py, accounts.py: tokens, passwords, sign-in"]
  end
  R --> SCH & LIM
  R --> AG & SV
  AG --> D
  SV --> D
  AG --> G & E & L
  AG --> DB
  SV --> DB
  L --> T
  T --> AG
  T --> SV
  G --> P
  R --> AUTH
  AUTH --> DB
  G & E & L & DB & SV --> CFG
  R -.-> ERR
```

Rules that hold this shape: routes contain no business logic; `domain` does no I/O and is tested in isolation; `ai` is the single
gateway to Gemini; prompts are Markdown files, not Python strings. Dependencies point downward only:
`api` to `services` and `agents`, then to `domain`, `db` and `ai`.

### 2A.4 Request lifecycle (every REST call)

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant M as FastAPI (app/main.py)
  participant A as Auth (auth.py)
  participant R as Route
  participant S as Service or agent
  participant D as Database
  B->>M: HTTPS request, Authorization Bearer token, X-Timezone
  M->>A: resolve identity (token, or guest = demo user)
  alt bad or expired token
    A-->>B: 401 {error, code: unauthorized}
  else valid
    M->>R: route (validated by schemas.py)
    R->>S: one call
    S->>D: read or write (rolled back on error)
    S-->>R: result
    R-->>B: 200 JSON
  end
  Note over M,B: every failure becomes {error, code}, provider text is never returned
```

The identity step gives an unknown browser its own private guest (`POST /api/guest` for the demo flow). Rate limits run in the
route before the agent, and only on the expensive calls: Ask, generation and voice starts.

### 2A.5 Main flows

**Upload notes** (PDF, text, photo, YouTube or article):

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant API as documents route
  participant P as pdf and links services
  participant G as Gemini (text, vision)
  participant DI as document_intelligence agent
  participant DB as Database
  B->>API: POST /api/upload-document (multipart, up to 10 MB)
  alt scanned PDF or photo
    API->>G: read_pdf or read_image
    G-->>API: text
  else text layer or .txt
    API->>P: extract_text
  else link
    API->>P: notes_from_link (YouTube via Gemini, article fetched with SSRF checks)
  end
  API->>DI: ingest_document(text)
  DI->>DI: chunk (about 200 words)
  DI->>G: name topics (up to 30) and titles
  DI->>G: embed chunks (reused when the same text was seen before)
  DI->>DB: documents, topics, chunks, chunk_embeddings, learner_mastery (starts at 50)
  DI-->>B: {document_id, status, topics_found}
```

**Ask Eklavya** (`POST /api/tutor/ask`):

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant API as tutor route (rate limited)
  participant V as voice_tutor agent
  participant S as search service
  participant R as retrieval (BM25 and vectors)
  participant G as Gemini (JSON)
  participant DB as Database
  B->>API: question, language
  API->>V: ask(question)
  V->>V: language check, prompt guard
  V->>S: search(question)
  S->>R: rank chunks by words and meaning
  R-->>V: best passages, match strength
  alt nothing relevant
    V-->>B: grounded false ("not in your notes")
  else passages found
    V->>G: answer only from the passages (JSON)
    alt Gemini busy or failed
      V-->>B: best passage with citation (still useful)
    else answered
      V->>DB: save doubt and timing
      V-->>B: answer, sources, terms, doubt_id
    end
  end
```

**Answer a quiz question and update mastery** (`POST /api/quiz/submit`; voice grading uses the same rules):

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser or voice tutor
  participant API as quiz route
  participant E as evaluation agent
  participant MC as misconception agent
  participant MD as mastery (domain)
  participant DB as Database
  B->>API: question_id, answer (A to D or option text)
  API->>E: grade
  E->>E: parse answer to a letter (unclear answers ask again)
  E->>DB: correct answer and option misconceptions
  alt wrong
    E->>MC: which belief caused this? (saved option text, else a Gemini label)
    MC->>DB: misconception (severity from confidence)
  end
  E->>MD: right: +15 x (1 - m/100), wrong: -10 x confidence (clamped 0 to 100)
  E->>DB: quiz_attempts (before, after), learner_mastery
  alt a right answer fixes an open misconception
    E->>DB: resolved = 1
  end
  E-->>B: result, explanation, mastery before and after, next action
```

**Voice session** (`WS /ws/voice`):

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser (mic, speaker, UI)
  participant W as voice_ws route
  participant L as live.py
  participant G as Gemini Live
  participant T as tools.py
  B->>W: connect (token, lang, tutor, mode, topic)
  W->>L: build system prompt for mode, topics, focus topic
  L->>G: open Live session with the tools for this mode
  G-->>W: ready
  W-->>B: session id, then standby
  loop each turn
    B->>W: PCM 16 kHz audio (binary)
    W->>G: audio
    G-->>W: PCM 24 kHz audio, transcript, tool calls
    W-->>B: audio (binary), transcript, phase, board, emotion
    G->>T: tool call (search_notes, grade_answer, show_board, ...)
    T-->>G: tool result (server-side work and logging)
  end
  alt Gemini side drops
    W->>L: reconnect once, tell the tutor where it was
    W-->>B: reconnecting (keep the call on screen)
  else browser side drops
    B->>W: connect again with the resume id (kept 10 minutes, once)
  end
  B->>W: end
  W-->>B: transcript saved, mission generated, summary
```

Barge-in: when Gemini reports an interruption, the server sends `interrupted` and the browser drops its queued audio at once.

**Daily reminders:** GitHub Actions calls `POST /api/reminders/run` with `X-Cron-Secret`. The server finds each student who
switched reminders on, builds the message from Today (topics due, cards, streak), sends web push and or email, and records the
day so nobody is reminded twice.

### 2A.6 Frontend architecture

**Frontend structure:**

```mermaid
flowchart LR
  APP["index.html and src/main.jsx"] --> SH["App.jsx shell: lazy sections, address hash, sign-in gate"]
  SH --> UI["ui: Rail, TopBar, Tabs, Feedback, AuthDialog, AccountDialog, Onboarding, Icon"]
  SH --> VW["views: Today, Study, Ask, Library, Flashcards, Progress, Groups"]
  CORE["core.js: one store, controllers, voice client, sound"] --> HK["hooks.js: useSelector, useT"]
  HK --> UI
  HK --> VW
  VW -->|"actions"| CORE
  UI -->|"actions"| CORE
  CORE --> ST["js/state, js/controllers, js/services, js/lib (plain modules, also run by node --test)"]
```

**State flow:**

```mermaid
flowchart LR
  EV["user action or server event"] --> AC["action (actions.js)"]
  AC --> RD["reducer (pure): next state"]
  RD --> STORE[("store: one state object")]
  STORE --> SEL["selectors: slices"]
  SEL --> UIX["UI re-renders only when its slice changes"]
```

Frontend rules: model output goes in with `textContent` only; only `services/` makes network calls; components never mutate
state; async work checks that its session is still current before it writes anything.

### 2A.7 Data model

Relations are held by columns named `user_id`, `document_id` and `topic_id`, and are enforced in application code. **The schema has
no foreign-key constraints.** That keeps one schema for SQLite and Postgres, but it means integrity depends on the code paths and
the tests. A bug in a delete path could leave orphan rows; deletes must therefore run in one transaction.

```mermaid
erDiagram
  users ||--o{ documents : "owns (user_id)"
  documents ||--o{ topics : "has (document_id)"
  documents ||--o{ chunks : "has (document_id)"
  topics ||--o{ chunks : "groups (topic_id)"
  chunks ||--o| chunk_embeddings : "vector (chunk_id)"
  users ||--o{ learner_mastery : "score per topic (user_id, topic_id unique)"
  topics ||--o{ learner_mastery : "scored (topic_id)"
  topics ||--o{ quiz_questions : "asked on (topic_id)"
  quiz_questions ||--o{ quiz_attempts : "answered as (question_id)"
  users ||--o{ quiz_attempts : "answers (user_id)"
  users ||--o{ misconceptions : "has (user_id)"
  users ||--o{ flashcards : "reviews (user_id)"
  users ||--o{ doubts : "asks (user_id)"
  users ||--o{ voice_sessions : "has (user_id)"
  voice_sessions ||--o{ transcripts : "contains"
  voice_sessions ||--o{ boards : "shows"
  users ||--o{ mock_exams : "takes"
  mock_exams ||--o{ mock_exam_items : "contains"
  users ||--o{ study_groups : "member of (group_members)"
  study_groups ||--o{ group_documents : "shares"
  users ||--o{ challenges : "creates"
  challenges ||--o{ challenge_attempts : "played by"
```

Tables not drawn: `learner_state`, `mastery_events`, `agent_logs`, `study_missions`, `password_resets`, `push_subscriptions`,
`feedback`, `ask_timings`, `vivas`, `viva_answers`, `debates`, `debate_rounds`, `group_members`, `study_times` (stretches of study
time; deleting a file or a subject only clears the link, so the hours stay), `twins`, `cases`.

Data rules: timestamps are UTC text, and the API turns them into the student's calendar day with `X-Timezone`; passwords are scrypt
hashes; reset tokens are stored hashed with a 30-minute expiry; challenge answers never leave the server until the student has played.

### 2A.8 Security architecture

| Layer | Control |
|---|---|
| Browser | Content Security Policy in `vercel.json` (scripts from self and Google only, no inline scripts, frames denied); model output is never rendered as HTML; `X-Frame-Options: DENY`; microphone allowed for the app only |
| Transport | HTTPS on Vercel and Render; WebSocket over `wss` |
| Identity | scrypt password hashes; HMAC-signed 30-day tokens; a guest is an isolated private account |
| Authorization | per-route checks: groups, challenges and reminders refuse guests; a student reads only their own data |
| Abuse | rate limits per student or address on Ask, generation, voice starts and sign-in; upload size cap; link import blocks private network addresses (SSRF) |
| Secrets | only `config.py` reads the environment; keys live in Render, Vercel and GitHub secrets, never in the repository |
| Owner | admin routes need `ADMIN_KEY` in a header and do not exist when it is unset |
| Signing key | production uses its own `AUTH_SECRET` from the Render dashboard; no key file is tracked in git (section 0) |

### 2A.9 Limits and scaling

| Limit | Value | Why |
|---|---|---|
| Voice session length | 14 minutes total, across reconnects | Gemini Live cost and session limits |
| Upload size | 10 MB per file | memory and reading time |
| Gemini timeouts | 30 s normal, 90 s for a whole document | stops requests hanging |
| Rate limit | 20 per minute per student or address | protects the Gemini quota |
| Group size | 50 members, 10 groups per person | keeps leaderboards meaningful |
| Free host | sleeps after about 15 minutes; first call about a minute | Render free plan |
| Process model | one uvicorn process; rate limits and login limits are in memory and reset on restart | fine for the pilot; must change before real scale |

Scaling path: move rate-limit and voice-resume state out of memory (into the database or a shared cache); move to a paid host
without sleep; keep the frontend on Vercel's CDN; add foreign keys and migrations before the schema grows.

### 2A.10 Architecture decisions

| Decision | Reason | Trade-off |
|---|---|---|
| One AI vendor (Gemini) | one set of keys, quotas and behaviour to reason about | no second opinion if Gemini degrades |
| No fallback content | the tutor must never teach what is not in the notes | students see errors when Gemini is down (Ask keeps the cited passage) |
| Backend holds the voice session | keys, tools and logs stay server-side | the backend carries audio, so it must stay responsive (lag monitor) |
| Layered backend with pure domain | rules are testable without the network | some indirection |
| Prompts as Markdown files | tutor behaviour can be reviewed and changed without code | prompt changes need the real-Gemini checks |
| React screens over plain shared logic | the store, controllers and helpers run under `node --test` with no browser or build | the JSX screens themselves are checked in the browser, not by the node tests |
| No database foreign keys | one schema for SQLite and Postgres | integrity depends on code paths and tests |
| Hosted free tiers | no cost for the pilot | cold starts; SQLite on Render is wiped on deploy |

---

## 3. Repository layout

```
eklavya/
├── readme.md                     public overview for judges and visitors
├── render.yaml                   Render blueprint for the backend (plan, start command, env var names)
├── samples/ml_notes.txt          sample notes (the demo's sample topics)
├── tools/smoke/                  real-browser checks against real Gemini (see its README)
├── verification/                 local verification artefacts (untracked)
├── .github/workflows/
│   ├── ci.yml                    runs backend pytest and frontend node tests on push and pull request
│   ├── reminders.yml             daily reminder trigger (13:30 UTC = 19:00 IST)
│   └── keep-awake.yml            pings /api/health; cron is commented out (off until judging)
├── docs/                         all documentation (this file is the entry point)
├── backend/                      Python 3.11, FastAPI
│   ├── main.py                   entry: uvicorn main:app, or python main.py
│   ├── requirements.txt          runtime dependencies
│   ├── requirements-dev.txt      test dependencies
│   ├── .env.example              every setting, documented
│   ├── app/
│   │   ├── main.py               create_app(): CORS, error handlers, routers, health route
│   │   ├── config.py             the only place environment variables are read
│   │   ├── errors.py             error classes and the JSON error handlers
│   │   ├── db.py                 schema, SQLite and Postgres connections, query helpers
│   │   ├── auth.py, accounts.py  tokens, password hashing, sign-in rules
│   │   ├── lag_monitor.py        logs when the event loop is blocked (voice drops)
│   │   ├── api/
│   │   │   ├── schemas.py        request body validation
│   │   │   ├── limits.py         per-student rate limiting hook
│   │   │   └── routes/           one file per resource (see section 6)
│   │   ├── services/             orchestration: dashboard, today, plan, search, groups, challenges,
│   │   │                         reminders, mailer, admin export, live stats, rate limit, guests, ...
│   │   ├── agents/               learning agents: quiz, evaluation, misconception, study mission,
│   │   │                         flashcards, mock exam, document intelligence, voice tutor, logger
│   │   ├── domain/               pure rules: mastery, spacing (revision), retrieval (BM25), concept map,
│   │   │                         streak, planner, scoring, board (whiteboard), misconceptions, echo guard,
│   │   │                         language check, prompt guard, PDF text extraction, badges
│   │   ├── ai/                   the only code that calls Gemini: gemini.py (text, vision), embeddings.py,
│   │   │                         live.py (voice session), tools.py (tools the tutor may call), prompts.py
│   │   └── prompts/              the tutor's instructions as Markdown (persona, language rules, misconception taxonomy, debate, viva)
│   ├── tests/                    pytest, 399 tests, Gemini replaced by test doubles
│   ├── scripts/                  check_gemini.py (real-key check), make_vapid_keys.py
│   ├── demo/                     demo.json and demo notes
│   └── data/                     local SQLite database and the auth secret file (both untracked, see section 0)
└── frontend/
    ├── index.html, admin.html, live.html   the three Vite pages: student app, owner's student list, public live dashboard
    ├── config.js                 backend address and user id (window.APP_CONFIG)
    ├── vite.config.js            build: the three pages into dist/ (hashed files in dist/build/); static files copied unchanged
    ├── package.json              scripts: dev (port 3000), build, preview, test
    ├── sw.js, manifest.webmanifest, icons/, fonts/   installable web app
    ├── vercel.json               headers (CSP, caching) and build settings for Vercel
    ├── api/simli-session.js      serverless function holding the avatar service key (optional feature)
    ├── css/                      tokens.css, base.css, components.css, skin.css, shell.css, print.css, live.css, admin.css
    ├── src/                      the React app: main.jsx, App.jsx, core.js, hooks.js, tabs.js, ui/, views/, pages/ (admin, live), effects.js, motion.js
    ├── js/                       plain modules shared by the app and the tests: state/, controllers/, services/, lib/, motion/, widgets/, avatar/
    ├── vendor/                   third-party browser libraries (three.js, gsap, lottie, force-graph, simli)
    └── tests/                    node:test suites, 297 tests
```

---

## 4. Backend in depth

### 4.1 Layer rules

* `api/routes`: validate input, call one service or agent, return the result. No business logic and no `try/except` for expected failures.
* `domain`: pure Python. No network, no framework, easy to unit test.
* `ai`: the only package that talks to Gemini. A failed call raises `LLMError`, which becomes HTTP 502 with a friendly message.
* Anything the model decides lives in a Markdown prompt in `app/prompts/`, not in Python strings.

### 4.2 Configuration

`app/config.py` reads the environment once into a frozen `Settings` object. Other modules import `settings`; none calls `os.getenv`.
A bad value (for example `PORT=abc`) stops startup with `ConfigError`. Copy `backend/.env.example` to `backend/.env` for local work.

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | none | required for any Gemini call |
| `GEMINI_MODEL` | `gemini-3.1-flash-lite` | text agents |
| `GEMINI_LIVE_MODEL` | `gemini-3.8-live` | live voice tutor |
| `GEMINI_EMBED_MODEL` | `gemini-embedding-001` | note search embeddings |
| `GEMINI_TIMEOUT_MS`, `GEMINI_LONG_TIMEOUT_MS` | `30000`, `90000` | normal and whole-document calls |
| `LIVE_VOICE` | `Kore` | the tutor's voice |
| `LIVE_AFFECTIVE_DIALOG` | `false` | emotion-aware voice (off) |
| `SESSION_CAP_SECONDS` | `840` | voice session length cap (14 minutes) |
| `HOST`, `PORT`, `RELOAD` | `0.0.0.0`, `5000`, `false` | server (`RELOAD` must stay off on Windows) |
| `ENABLE_DOCS` | `false` | serves `/docs`, `/redoc`, `/openapi.json`; keep off in production |
| `CORS_ORIGINS` | `*` | allowed frontend origins, comma separated |
| `LOG_LEVEL`, `MAX_UPLOAD_MB` | `INFO`, `10` | logging, upload size limit |
| `RATE_LIMIT_PER_MINUTE` | `20` | per student (or address) for Ask, generation and voice starts; `0` turns it off |
| `DATABASE_URL` | none | Postgres (Neon) when set; otherwise SQLite |
| `DB_PATH`, `DB_SCHEMA` | `data/eklavya.db` | SQLite file; Postgres schema |
| `SAMPLES_DIR`, `DEMO_USER_ID` | `../samples`, `1` | demo notes location and the demo student |
| `APP_TIMEZONE` | `Asia/Kolkata` | the calendar for "today", streaks and reminders when the browser sends no zone |
| `AUTH_SECRET` | generated into `data/.auth_secret` if empty | signs login tokens. Set it in production: a key file is lost whenever Render's free plan restarts the server, and that would sign everyone out (see section 0) |
| `APP_URL` | `http://localhost:3000` | address used in emailed links |
| `GOOGLE_CLIENT_ID` | none | enables Google sign-in |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | none | email (reset links and reminders) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | none | web push (create with `scripts/make_vapid_keys.py`) |
| `CRON_SECRET` | none | protects `POST /api/reminders/run` |
| `ADMIN_KEY` | none | owner's student list and export; with no key those routes do not exist (404) |

### 4.3 Identity

* **Guest:** a request with no token is the shared demo student (user id 1). For the public demo, each browser gets its own private guest through `POST /api/guest`, cleaned up after 7 days.
* **Signed in:** `Authorization: Bearer <token>` on REST; `?token=<token>` on the WebSocket. Tokens are HMAC-signed and last 30 days. A bad or expired token returns 401, and the client signs out.
* Any `user_id` sent in a body or query is ignored (old clients still send it).
* `X-Timezone: <IANA name>` on REST requests sets the student's calendar day.
* Groups, challenges and reminders refuse guests (400, "needs your own account").
* Passwords are hashed with scrypt. Login rate limits (15-minute window): 5 attempts per email and 30 per address; the sixth wrong login returns 429.

### 4.4 Errors

Every failure returns `{"error": "<plain sentence>", "code": "<machine code>"}` (validation adds `fields`).

| Code | HTTP | Meaning |
|---|---|---|
| `bad_request` | 400 | invalid input or state |
| `unauthorized` | 401 | missing or expired login |
| `not_found` | 404 | unknown resource, or an admin route with no key set |
| `payload_too_large` | 413 | upload over `MAX_UPLOAD_MB` |
| `invalid_request` | 422 | validation failed (includes `fields`) |
| `too_many_requests` | 429 | rate limit; `Retry-After` header |
| `llm_unavailable` | 502 | Gemini failed or is busy; the message is already friendly |
| `internal_error` | 500 | unexpected; details are logged, never sent |

Provider error text never reaches the client. Database writes roll back on error.

### 4.5 Learning logic (the rules)

These rules are implemented in `domain/` and `agents/`, and are explained to the student in the UI.

* **Mastery** per topic starts at 50. A right answer adds `15 × (1 − mastery/100)`. A wrong answer subtracts `10 × confidence`. Values are clamped to 0–100. Confidence comes from the tutor's tone reading (default 0.5).
* **Misconceptions:** each wrong option is written with the wrong belief it represents; otherwise Gemini classifies the error against a fixed label list (`prompts/misconception_taxonomy.md`). Severity follows confidence: 0.7 or more is high, 0.4 or more is medium, otherwise low. A misconception is resolved when the topic is next answered correctly.
* **Revision spacing:** mastery under 40 returns after 1 day, under 60 after 2, under 75 after 4, under 90 after 7, otherwise 14. Topics never practised are "new", not "due".
* **Streak:** consecutive days with an answer, a voice session with turns, or a flashcard review.
* **Flashcards:** Leitner boxes 0 to 5, returning after 0, 1, 3, 7, 14 and 30 days. "Got it" moves up a box; "Again" returns to box 0; "Hard" steps back one.
* **Viva:** 5 questions, up to 2 marks each in half marks, out of 10. An answer that does not address the question scores 0.
* **Debate:** each student argument gets evidence, logic and rebuttal scores (0–10); the verdict is a draw when final scores are within 0.5.
* **Focused test** (learn and test): 3 distinct questions graded on the server; revise has 2.
* **Mock exam:** weakest topics first; unanswered counts as wrong and does not move mastery; handing in more than 2 minutes late grades nothing.
* **Group points** (rolling 7 days): 10 per right answer, 2 per other answer, 1 per flashcard review, 5 per voice session with turns. Limits: 10 groups per person, 50 members per group.
* **Badges:** 15 fixed achievements, computed on request and not stored.

### 4.6 Retrieval (search over notes)

Notes are cut into roughly 200-word chunks under topics. A question is answered by combining word-level ranking (BM25) with meaning-level
similarity (Gemini embeddings, `chunk_embeddings`). Each answer returns the passages it used, the number of passages searched, the
search time, and a match strength (`strong`, `partial`, `none`). When Gemini is busy, Ask still shows the best passage with its citation.

### 4.7 Voice tutor

The voice session runs on Gemini Live. The browser streams microphone audio to `/ws/voice`; the backend forwards it to Gemini and
streams speech back. The tutor may call tools: `search_notes`, `report_learner_state`, `show_board` (all modes), plus
`ask_quiz_question`, `grade_answer`, `get_mission` (learn, test, free), `ask_viva_question`, `mark_viva_answer`, `finish_viva` (viva),
and `score_argument`, `finish_debate` (debate). The protocol (messages, audio format, error codes, resume rules) is in Appendix A (section 6 there).

Safety and quality measures in the voice path:
* **Echo guard** (`domain/echo.py`): on laptop speakers the tutor can hear itself. During a test the microphone is ignored while the tutor speaks, echo-like speech is dropped, and a bare spoken letter is never graded.
* **Session cap** of 14 minutes. The count carries across reconnects.
* **Dropped calls:** if Gemini's side drops, the server reconnects once by itself. If the browser's side drops, the call resumes with `&resume=<session id>` for 10 minutes, once, for the same student.
* **Event loop lag:** voice sockets share the event loop with ordinary requests. `lag_monitor.py` logs when the loop is blocked for more than a few seconds, because a long block drops every voice call.
* **Prompt guard** (`domain/prompt_guard.py`) and the language check (`domain/language_check.py`) keep the tutor on the notes and in the chosen language.

### 4.8 Data model

Defined in `backend/app/db.py`. Timestamps are UTC text; the API converts them to the student's calendar day.

| Group | Tables |
|---|---|
| Accounts | `users`, `password_resets`, `push_subscriptions`, `feedback` |
| Notes | `documents`, `topics`, `chunks`, `chunk_embeddings` |
| Learning | `learner_mastery`, `misconceptions`, `quiz_questions`, `quiz_attempts`, `study_missions`, `learner_state`, `mastery_events`, `agent_logs`, `ask_timings`, `doubts` |
| Voice | `voice_sessions`, `transcripts`, `boards`, `vivas`, `viva_answers`, `debates`, `debate_rounds` |
| Practice | `flashcards`, `mock_exams`, `mock_exam_items` |
| Study time | `study_times` (one row per stretch: kind, start, end, subject and topic) |
| Social | `study_groups`, `group_members` (with `share_hours`), `group_documents`, `challenges`, `challenge_attempts` |

Deleting a document also deletes the progress on its topics, but never study hours: they only lose the link. Deleting an account
erases everything the student owns.

**Study time** (`domain/study_time.py`, `services/study_time.py`): the timer's stretches arrive with their own ids, so a resend adds
nothing. Voice lessons, tests, cards, written answers, challenges and mock exams add their time by themselves. Overlapping minutes
count once (hand-added time is added as it is), and days are the student's own (`X-Timezone`).

---

## 5. API overview

Full request and response shapes are in Appendix A (section 5 there). The table below lists every route in the code today. **G** means it works for a guest; **U** means it needs a signed-in account.

| Area | Routes | Auth |
|---|---|---|
| Health | `GET /api/health`, `GET /` | none |
| Accounts | `POST /api/auth/signup`, `/login`, `/google`, `/forgot`, `/reset`, `POST /api/guest`, `GET /api/auth/config`, `GET /api/auth/me`, `POST /api/auth/password`, `POST /api/auth/delete` | mixed (see code) |
| Reminders | `GET` and `PUT /api/reminders`, `POST /api/push/subscribe`, `POST /api/push/unsubscribe`, `POST /api/reminders/test`, `POST /api/reminders/run` (cron secret) | U, cron secret for `run` |
| Notes | `POST /api/upload-document`, `POST /api/import-link`, `DELETE /api/documents/{id}`, `POST /api/demo/seed`, `GET /api/dashboard`, `GET /api/topics/{id}` | G |
| Today and plan | `GET /api/today`, `GET`, `PUT`, `DELETE /api/plan`, `GET /api/concept-map`, `GET /api/history`, `GET /api/boards`, `GET /api/mastery-history`, `POST /api/missions/generate` | G |
| Quiz and flashcards | `POST /api/quiz/generate`, `POST /api/quiz/submit`, `GET /api/flashcards`, `POST /api/flashcards/generate`, `GET /api/flashcards/due`, `POST /api/flashcards/{id}/review`, `POST /api/flashcards/reset` | G |
| Ask | `POST /api/tutor/ask`, `GET /api/doubts`, `DELETE /api/doubts/{id}`, `DELETE /api/doubts` | G |
| Mock exam and badges | `POST /api/mock-exam/start`, `POST /api/mock-exam/{id}/submit`, `GET /api/mock-exam/{id}`, `GET /api/mock-exams`, `GET /api/badges` | G |
| Groups | `GET`, `POST /api/groups`, `POST /api/groups/join`, `GET /api/groups/{id}`, `DELETE /api/groups/{id}/members/me`, `POST` and `DELETE /api/groups/{id}/notes...`, `POST /api/groups/{id}/notes/{doc}/add`, `PUT /api/groups/{id}/share-hours` | U |
| Study time | `GET`, `POST /api/study-time`, `POST /api/study-time/by-hand`, `PUT /api/study-time/goal`, `GET /api/study-time/month`, `/day`, `/week`, `PUT` and `DELETE /api/study-time/{id}` | G |
| Challenges | `GET`, `POST /api/challenges`, `GET /api/challenges/{code}`, `POST /api/challenges/{code}/play`, `GET /api/challenges/{code}/result` | U |
| Feedback and demo | `POST /api/feedback`, `GET /api/feedback/mine`, `GET /api/feedback/summary`, `GET /api/demo/circle`, `GET /api/behind-the-scenes` | mixed |
| Live dashboard | `GET /api/live` (anonymous totals and activity, no names) | none |
| Owner | `GET /api/admin/students`, `GET /api/admin/students/{id}`, `GET /api/admin/export` (header `X-Admin-Key`) | admin key |
| Voice | `WS /ws/voice` | token or guest |

Error format and codes: section 4.4. CORS is open to `CORS_ORIGINS`.

---

## 6. Frontend in depth

The frontend is React, built by Vite into three pages. Screens live in `src/`; the store, controllers, services and plain helpers
live in `js/`, so `node --test` can run them without a browser or a build.

| Part | Where | What it does |
|---|---|---|
| Pages | `index.html` → `src/main.jsx`; `admin.html` → `src/pages/Admin.jsx`; `live.html` → `src/pages/Live.jsx` | the student app, the owner's student list, the public live dashboard |
| State | `js/state/` (store, reducer, actions, selectors) | one store, read in React through `src/hooks.js` |
| Logic | `js/controllers/`, `js/services/`, `js/lib/` | wired once in `src/core.js`; no React inside |
| Screens | `src/views/*.jsx`: Today, Study, Ask, Library, Flashcards, Progress, Groups | what the student sees |
| Shared UI | `src/ui/*.jsx` | rail, top bar, tabs, sign-in, account and command-menu dialogs, onboarding, tour, feedback, icon |
| Effects | `src/effects.js`, `src/motion.js`, `js/motion/`, `js/widgets/` | reveal and count-up animation, the 3D scenes (three.js engines driven from React), the wake-up note |
| Styles | `css/*` | tokens, base, components, skin, shell, print, live and admin styles |

### 6.1 How it fits together

`src/core.js` builds the store, services and controllers once. Screens render state and report intent; only `services/` touches the
network. Model output is only ever shown as text, never as HTML. Async work never outlives its session: the voice client numbers
each session and ignores late leftovers.

Notable pieces: `services/voice-client.js` (microphone, WebSocket, audio playback and barge-in), `services/api-client.js` (REST, the
only HTTP code), `controllers/session-controller.js` (voice session logic, text-mode fallback), `controllers/notes-controller.js`
(uploads, demo, removal), `controllers/home-controller.js` (Today, flashcards, plan), `lib/strings.js` (English and Hindi text).

### 6.2 The shell and its parts

* `src/core.js` builds the single store and the controllers once, and attaches the voice client. It also holds small cross-screen
  signals (`bus`, `uploads`, `voiceHooks`).
* `src/hooks.js`: `useSelector(selector)` subscribes to a slice of the store; `useT()` returns the translator in the current language.
* `src/App.jsx`: the shell. It loads sections lazily (each one is a separate download), keeps the address hash in step with the open
  section, and shows the sign-in dialog until the visitor chooses an identity. No data is requested before that.
* `src/ui/`: rail, top bar, tabs (keyboard and phone bar), banner and toasts, the sign-in, account and command-menu dialogs, onboarding, tour, feedback, icon.
* `src/views/`: one file per section (`Today`, `Study`, `Ask`, `Library`, `Flashcards`, `Progress`, `Groups`); the biggest two keep their parts in the `study/` and `progress/` folders.
* `src/tabs.js`: the list of sections shown in the rail and the phone bar.
* The study timer runs on the phone: its rules and the queue of finished time are plain functions in `js/lib/study-timer.js`
  (time is worked out from the start moment), shared state in `src/study.js`, screens in `src/ui/StudyTimer.jsx` and
  `src/views/progress/StudyRecord.jsx`.

### 6.3 What was checked after the switch (2026-12-13)

Deployed to production the same day and walked through in headless Chrome with no console errors: guest sign-in, demo notes, every
screen, Ask, flashcards, a test round and the live page. **Not verified:** a real signed-in account (sign-up, account dialog,
onboarding, real groups and challenges), Google sign-in, real microphone speech, viva and debate modes, photo upload, and the
owner's student list with the production key.

### 6.4 Build and run

```
cd frontend
npm install
npm run dev          # Vite dev server with hot reload on http://localhost:3000
npm run build        # production bundle in dist/ (what Vercel runs)
npm run preview      # serve dist/ locally
npm test             # node:test suites for the shared logic (297 tests)
```

Backend address: `frontend/config.js` sets `apiBase`. Locally it points at `http://localhost:5002` (it must match the backend `PORT`).
The override `?api=<url>` works for a single test. Note: the deployed backend only accepts the production frontend origin
(`CORS_ORIGINS`), so local tests must use a local backend.

### 6.5 Design

The layout comes from `docs/design/new-frontend/`, in a sky-blue palette (main colour `#bfd5ea`, accent `#2b5c88`; every value is in
`css/tokens.css`). Light is the default; dark follows the OS or the toggle. Amber means "the tutor is speaking". Type is DM Sans, DM Mono,
Instrument Serif and Kalam for the whiteboard (bundled in `frontend/fonts`); no text is smaller than 13 px (a test checks it).
Radii are small (4 px panels, 6 px controls). Accessibility rules in place: WAI-ARIA tabs, real `<dialog>` elements, polite live regions for
tutor turns and call state, keyboard-operable concept map, reduced-motion support. axe-core reported zero violations on the main
screens (earlier build).

---

## 7. Deployment

| Part | Where | How it deploys |
|---|---|---|
| Frontend | Vercel, project in `frontend/.vercel` (not connected to GitHub) | manual: `vercel deploy --prod --yes` from `frontend/`. `vercel.json` sets `buildCommand: npm run build` and `outputDirectory: dist`, so the build must pass first. |
| Backend | Render free plan, Singapore | automatic on push to `main`, using `render.yaml` (`rootDir: backend`, start command with WebSocket keepalive settings, health check `/`). The free plan sleeps after about 15 minutes idle; the first request can take about a minute. |
| Database | Neon Postgres | `DATABASE_URL` in Render. Without it, SQLite on Render's disk is wiped on each deploy (free plan has no persistent disk). |
| Reminders | GitHub Actions cron (`reminders.yml`) | calls `POST /api/reminders/run` daily with `X-Cron-Secret`. Needs repository secrets `API_URL` and `CRON_SECRET`. Its last six scheduled runs failed and started 4 to 17 hours late; a different scheduler is planned (section 12A). |
| Keep-awake | GitHub Actions (`keep-awake.yml`) | pings `/api/health` by hand only. The schedule is commented out, so nothing keeps the free server awake and no Render hours are used (plan in section 12A). |
| Continuous integration | GitHub Actions (`ci.yml`) | runs backend pytest and frontend `npm test` on push and pull request. No secrets; tests never call Gemini. |

Production addresses: frontend `https://eklavya-lime.vercel.app`, backend `https://eklavya-api-1bhf.onrender.com`.

Environment variables in production (names only; values live in the Render and Vercel dashboards and in GitHub secrets, never in the
repository): `GEMINI_API_KEY` (set in Render dashboard), `AUTH_SECRET` (generated by Render), `CORS_ORIGINS`, `DATABASE_URL`, and,
if the features are used, `GOOGLE_CLIENT_ID`, the `SMTP_*` set, the `VAPID_*` set, `CRON_SECRET`, `ADMIN_KEY`, `APP_URL`.

Security headers and the Content Security Policy live in `frontend/vercel.json`. Scripts are allowed from `'self'` and the Google sign-in script; connections are allowed only to the backend, Google sign-in, Gemini and Simli. Frame ancestors are denied. The earlier script hash is gone, because the bundled build has no inline script to protect (the test for it matches).

---

## 8. Running locally

```
:: backend (Windows)
cd backend
pip install -r requirements.txt
copy .env.example .env         :: then set GEMINI_API_KEY (free key: https://aistudio.google.com/apikey)
python main.py                 :: PORT from .env, default 5000 (the frontend config expects 5002 unless you change it)

:: frontend (second terminal)
cd frontend
npm install
npm run dev                    :: the app on http://localhost:3000
```

Open the page in Chrome. Voice needs a microphone permission and headphones are recommended. Without a microphone the same tutoring runs in text mode.

Check the Gemini configuration (model IDs and a real Live round trip):

```
cd backend
python scripts/check_gemini.py
```

---

## 9. Testing

| Suite | Command | Count | Needs |
|---|---|---|---|
| Backend unit and API tests | `cd backend && python -m pytest -q` | 399 collected | nothing (Gemini is faked) |
| Frontend logic tests | `cd frontend && npm test` | 297 | nothing |
| Real-browser checks | `tools/smoke/` (see its README) | 4 scripts | Chrome, a fake microphone, a real Gemini key, a throwaway backend |
| Gemini configuration | `python backend/scripts/check_gemini.py` | | a real Gemini key |

CI runs the first two on every push and pull request. The smoke tests are run by hand before a release or deploy. They check: the
first-time guide, the Today plan, the exam planner, Hindi labels, the concept map, flashcards, photo of notes, phone layout,
accessibility, the three-question test with a wrong answer, dropped-call recovery and the voice modes (viva, debate, revise, photo).

The Live verification in this session was done in headless Chrome against a local backend: sign-in and guest, demo notes loading
(3 documents, 11 topics), search, folding a document, the remove confirmation, and the flashcard flip and rating with real cards.

---

## 10. Operations runbook

| Symptom | Likely cause | What to do |
|---|---|---|
| First request takes about a minute | Render free plan asleep | expected; the page shows "waking up". Turn on keep-awake for judging. |
| Voice drops with "keepalive ping timeout" (1011) | the event loop was blocked | read the `lag_monitor` warning in the logs and find the blocking call. |
| `llm_unavailable` (502) or "Gemini busy" | quota or model overload | wait and retry; check the Gemini quota in AI Studio. Ask still shows the cited passage. |
| 429 `too_many_requests` | per-student rate limit | wait for `Retry-After`; raise `RATE_LIMIT_PER_MINUTE` if it is too tight. |
| Everyone signed out after a deploy | `AUTH_SECRET` changed or regenerated | expected once. Keep the secret stable in Render. |
| Notes vanish after a deploy | SQLite on Render's free disk | set `DATABASE_URL` (Neon). |
| Login works locally, fails in production | CORS or wrong `apiBase` | check `CORS_ORIGINS` on Render and `apiBase` in `frontend/config.js`. |
| Reminders not arriving | cron secret or secrets missing | check the GitHub Actions run, the `API_URL` and `CRON_SECRET` repository secrets, and SMTP or VAPID settings. |
| Admin routes return 404 | `ADMIN_KEY` not set | this is by design. Set a long random key to use them. |
| Redeploy the frontend | manual | from `frontend/`: `vercel --prod` (after `npm run build` passes, once the branch is merged). |

Logs: the backend logs at `LOG_LEVEL`. Agent decisions are stored in `agent_logs` and shown in Progress as "why the tutor did that".

---

## 11. Privacy, data and rules the code follows

* Student data is private to the account. Demo visitors get a private guest, removed after 7 days.
* Keys live only in `backend/.env` (local, not committed) or the hosting dashboards. Only `app/config.py` reads the environment.
* Gemini is called from the backend only.
* Model output is never rendered as HTML.
* Public pages (`/api/live`) show counts only: no names and no text.
* Hinglish is written in Roman letters. The tutor addresses everyone as "aap", never assumes gender, and never uses the words bhai, yaar or dost.
* Data export and account deletion exist (`/api/admin/export` for the owner; `POST /api/auth/delete` for students).
* `privacy.html`, `terms.html` and `help.html` are static pages. No lawyer has checked the terms.
* A student downloads their own data with `GET /api/me/export`; a guest erases it with `POST /api/me/erase`.

---

## 12. Current state, by area

| Area | State |
|---|---|
| Product features in section 1.1 | built and in the live app |
| Backend | complete for current features; 399 tests |
| Frontend | React only (Vite), live on Vercel; 297 logic tests |
| Accounts, Google, reset email, reminders | built; each needs its settings (section 7) |
| Pilot with real students | planned, not started (see [PILOT.md](PILOT.md)) |
| Play Store packaging | last; not started |

Not built (from the handoff, still true): dark debate screen, first-run microphone-permission screen, side-by-side Progress layout
from the design file, a realistic video avatar (a paid vendor; the drawn avatar sits behind its own component), Hindi text for the
newer screens, email verification at sign-up, per-user Gemini usage limits (guests can currently use Gemini freely), error tracking,
and Play Store packaging.

---

## 12A. Next work (decided 2026-12-21)

A review from a student's point of view found that college exams are written, one subject at a time, and students prepare from old
papers, while the app only had multiple-choice tests, one exam date, and a tutor that forgets the student after every call. Five
steps were chosen. Each is tested and released before the next one starts.

**Status (2026-12-22):** steps 0 to 5 are built and live. Checked: backend and frontend tests (on SQLite), phone-size browser
checks, and the main new calls on the live server. Not checked: a real voice call with its wrap-up and notes, and a real old paper
file. Differences from the plan: written-paper patterns are three presets; the tab is still called Notes; moving a file into a
subject does not merge topics with the same name.

| Step | What | Main files |
|---|---|---|
| 0 | Commit and publish the React work; stop tracking the signing key | `.gitignore`, `backend/data/` |
| 1 | Fixes first: other students can no longer open someone's notes by number; a guest who signs up keeps their notes and progress; new questions in every test instead of repeats; PPTX, DOCX and Markdown files and pasted text; page numbers in sources; code, tables and maths drawn correctly; the study plan says what does not fit; a visible Talk / Type switch; no reminder switch until reminders work; a privacy page | `services/access.py` (new), `accounts.adopt_guest`, `agents/quiz.py`, `domain/pdf.py`, `domain/planner.py`, `js/lib/markdown.js` |
| 2 | Subjects, units and one exam date per subject; the plan and a "ready" figure follow them; the files of one subject share one topic list | `subjects` and `units` tables, `services/subjects.py` |
| 3 | Written exam practice: old papers read into questions ("asked in 4 of 5 papers"), 2, 5 and 10 mark answers typed, spoken or photographed, marked point by point (the server adds up the marks; Gemini only judges which points are covered) | `agents/papers.py`, `agents/written.py`, `domain/marking.py` |
| 4 | A tutor that remembers: a private note about the student in the voice prompt, written lesson notes after each call, past lessons, minutes left today and a calm wrap-up before the call limit | `services/student_context.py`, `agents/lesson_notes.py` |
| 5 | Night before the exam: one-page revision sheets per unit, an hour-by-hour plan, flashcards and sheets that work offline | `agents/revision_sheet.py`, `domain/cram.py`, `js/lib/offline.js` |

Rules for every step: a new table also goes into the delete-account and delete-notes lists (`accounts._USER_TABLES`,
`services/documents._PROGRESS_TABLES`); new Gemini calls go through `ai/gemini.py` and the rate limit, and their results are stored;
every new label has English and Hindi text.

**Saved for later: keep the free server awake and send reminders on time.** Nothing keeps it awake today. Render's free plan gives
750 hours a month per account: awake all day uses about 744, awake from 7 am to 1 am about 558. The plan is a free cron-job.org
account (time zone India) with two jobs: `GET /api/health` every 10 minutes from 7 am to 1 am, and `POST /api/reminders/run` at 7 pm
with the `X-Cron-Secret` header. First change that endpoint to answer at once and send in the background; then add a `REMINDERS_ON`
setting and remove `keep-awake.yml` and the schedule in `reminders.yml`. The other choice is Render Starter (about $7 a month, no sleeping).

**Also later:** WhatsApp join links, voice placement interviews, diagrams on the board, more Indian languages, a teacher view, a
second Gemini key, removing unused server addresses, Play Store.

---

## 12B. Six rounds (decided 2026-12-23)

Eklavya is a self mentor: a function goes in only if it helps a student learn on their own, so timetables, attendance and
deadlines are out. It is for students of any field, with no age check and no age text. Each round is released on its own.

| Round | What | State |
|---|---|---|
| 1 | Study timer, today and week, hours next to improvement, diary, weekly report, friends' hours | built and released |
| 2 | Edit your own cards, files and topics; search inside notes; one settings page; help and terms pages | built and released |
| 3 | Fit any field: field-aware prompts and question styles, marks 1 to 20, diagrams, photo doubts, safety lines | built and released |
| 4 | My Twin (find the mistakes in "your" answer) and Real case (talk your chapter as a person) | built and released |
| 5 | Speak Hindi and write English; notes check-up | next |
| 6 | Your own voice; group brain; what can I skip | planned |

Checked for round 1: backend and frontend tests; the timer in real Chrome at phone width, in English and Hindi (closed tab, two
tabs, no internet, server asleep, forgotten timer, across midnight, sign-out). Not checked: the bell with a locked phone (a web
page cannot ring then), and a real voice call counted into the study time (the server tests cover the overlap).

**Round 4.** My Twin (`agents/twin.py`): an answer with 2 or 3 planted mistakes, taken from the student's own open mistakes; a
second reader (`agents/fact_check.py`) refuses an answer with a wrong line nobody planted. A line counts only when the student
also fixes it. Real case (`agents/cases.py`): a made-up person, by voice (mode `case`, `prompts/persona_case.md`, tools
`case_goal` and `finish_case`) or typed. A goal counts only when a second, strict reader agrees the student's words did it.
In a voice case the goal counts on the tutor's call if that reader is busy, and the report quotes words only when they were
really heard. The nine ways to study are grouped as Learn, Test yourself and Only on Eklavya.

Checked for round 4: ten real-Gemini twin answers (every planted line wrong, no other line wrong); typed cases in five fields;
the strict reader on nine sentences (9 right); phone-width browser check in English and Hindi with a scripted Gemini. Not
checked: a real voice case with a microphone.

---

## 13. Decisions that are settled

* One AI vendor (Gemini) for text, voice, vision and embeddings. No fallback content.
* Backend layers and dependency direction (section 4.1).
* Frontend data contract is REST plus one WebSocket; the frontend can be replaced without touching the backend.
* The frontend is React only (switched 2026-12-13); the store, controllers and helpers stay plain modules that `node --test` can run.
* Hosting: Vercel (frontend), Render (backend), Neon (database), GitHub Actions (cron and CI).

---

## 14. Glossary

| Term | Meaning |
|---|---|
| Topic | one concept extracted from notes; mastery is tracked per topic |
| Document | one uploaded file or link; its topics are grouped under it |
| Mastery | 0–100 score per topic, moved by answers |
| Misconception | a specific wrong belief, named and tracked until corrected |
| Mission | a short study task generated from the weakest topic |
| Route (Today) | the three steps for today: recall, concept, cards |
| Board | a whiteboard card (formula, steps or table) drawn by the tutor |
| Doubt | a question asked in Ask, saved for later |
| Guest | a private demo account for one browser |
| Leitner box | a flashcard's stage (0–5), setting when it returns |
| Barge-in | the student interrupts the tutor mid-sentence |
| Echo guard | rules that stop the tutor's own voice from being graded or answered |

---

## 15. Related documents

| File | Use it for |
|---|---|
| [PROJECT_HANDOFF.md](PROJECT_HANDOFF.md) | API request and response shapes, voice protocol, error codes, data model detail (dated 2026-11-02) |
| [CODEBASE.md](CODEBASE.md) | code layout and backend rules in more depth |
| [ARCHITECTURE.md](ARCHITECTURE.md) | voice session design and key decisions |
| [PRD.md](PRD.md) | product requirements |
| [DESIGN.md](DESIGN.md) | visual design system |
| [PILOT.md](PILOT.md) | pilot plan and success measures |
| [CHECKLIST.md](CHECKLIST.md), [LOG.md](LOG.md) | progress checklist and decision log |
| [../tools/smoke/README.md](../tools/smoke/README.md) | real-browser checks |
| [../readme.md](../readme.md) | public overview |

---

## Appendix A. API, voice protocol and data reference

Copied from the handoff (`PROJECT_HANDOFF.md`, sections 4 to 8 and 10, dated 2026-11-02) so this file is complete. The endpoints and shapes were checked against the route list in section 5 of this guide; re-check any field against the code before relying on it.

### 4. Identity, headers and errors

- **Guest = demo student** (user id 1, shared by everyone, data reset by "Load demo notes"). No token means guest.
- **Signed in**: `Authorization: Bearer <token>` on REST; `?token=<token>` on the WebSocket. A bad or expired token gives **401**; the
  client should sign out and show the login screen. Any `user_id` sent in a body or query is **ignored** (old clients still send it).
- `X-Timezone: <IANA name>` (for example `Asia/Kolkata`) on every REST request. "Today", streaks, plans and the study pack use it.
- Groups, challenges and reminders **refuse the guest** (400 "needs your own account").
- CORS is open to `CORS_ORIGINS` (default all). All bodies are JSON except uploads (`multipart/form-data`).
- **Errors** are always `{"error": "<plain sentence>", "code": "<machine code>"}` (validation errors add `fields`). Codes seen:
  `bad_request` 400, `unauthorized` 401, `not_found` 404, `too_many_requests` 429, `payload_too_large` 413, `invalid_request` 422 (adds `fields`),
  `llm_unavailable` 502 (Gemini failed or busy; the message is already friendly), `internal_error` 500, `http_error` (anything else). Provider text never appears in a message.
- Rate limits (in memory, 15-minute window): login 5 per email and 30 per IP, signup 10 per IP, forgot 3 per email and 10 per IP,
  Google 30 per IP. The 6th wrong login returns 429.

### 5. REST API

`auth` column: **G** = works for the guest, **U** = needs a signed-in user. Shapes are abbreviated to the fields a UI needs.

#### 5.1 Accounts
| Method and path | Auth | Body | Returns |
|---|---|---|---|
| GET `/api/auth/config` | any | | `{google_client_id \| null, email: bool, push_key \| null}` what the server has switched on |
| POST `/api/auth/signup` | none | `{name?, email, password}` (8+ chars) | `{token, user:{id,name,email,guest:false}}` |
| POST `/api/auth/login` | none | `{email, password}` | same |
| POST `/api/auth/google` | none | `{credential}` (Google ID token) | same; links by email |
| GET `/api/auth/me` | G | | `{id,name,email,guest, has_password, google}` |
| POST `/api/auth/password` | U | `{current_password?, new_password}` | `{changed:true}` (Google-only accounts may omit the current one) |
| POST `/api/auth/forgot` | none | `{email}` | always the same polite `{sent:true,message}` (needs email set up, else 400) |
| POST `/api/auth/reset` | none | `{token, password}` | login result; the token comes from the emailed link `/?reset=<token>` (valid 30 minutes) |
| POST `/api/auth/delete` | U | `{password?, confirm?}` | `{deleted:true}`; erases everything |

#### 5.2 Reminders
| GET `/api/reminders` | U | | `{push, email, devices, push_available, email_available, push_key}` |
|---|---|---|---|
| PUT `/api/reminders` | U | `{push?, email?}` | same |
| POST `/api/push/subscribe` | U | a browser `PushSubscription` `{endpoint, keys:{p256dh,auth}}` | settings |
| POST `/api/push/unsubscribe` | U | `{endpoint, keys}` | settings |
| POST `/api/reminders/test` | U | | `{push: n, email: bool}` sends one now |
| POST `/api/reminders/run` | secret | header `X-Cron-Secret` | `{users,push,email,skipped}`; a GitHub Actions cron calls it daily at 13:30 UTC |

#### 5.3 Notes and topics
| POST `/api/upload-document` | G | multipart `file` (pdf, txt, image) or form `text` | `{document_id, status, topics_found:[{id,topic_name}]}` |
|---|---|---|---|
| POST `/api/import-link` | G | `{url}` (YouTube or article) | same as upload |
| DELETE `/api/documents/{id}` | G | | `{deleted}`; also deletes the progress on its topics |
| PUT `/api/documents/{id}` | G | `{name}` | `{id, name}` renames the file |
| PUT `/api/topics/{id}` | G | `{name}` | `{id, name}` renames the topic |
| DELETE `/api/topics/{id}` | G | | `{deleted}`; its cards, scores and mistakes go, its notes and study hours stay |
| GET `/api/search?q=` | G | | `{notes:[{topic_id,topic,document,text}], cards:[{id,topic_id,front,back}], doubts:[{id,question}], lessons:[{id,title}]}`, at most 6 each |
| GET / PUT `/api/profile` | G | `{course, semester, name?, field?, likes?}` | GET: `{name, email, course, semester, field, likes, field_used, guest}` |
| POST `/api/tutor/ask-photo` | G | multipart `file`, `question?`, `language` | as `/api/tutor/ask`, plus `asked`. An exercise also has `hint`; words about self-harm give `care:{message, helplines}` |
| GET `/api/me/export` | G | | `{you, data:{table: rows}}` without secrets |
| POST `/api/me/erase` | guest only | | `{deleted:true}`; an account is deleted with `POST /api/auth/delete` |
| POST `/api/twin` | G | `{topic_id}` | `{twin_id,topic,lines,total,common,found[]}` |
| POST `/api/twin/{id}/check` | G | `{line, fix}` | the same, plus `result` (`right`, `not_fixed`, `not_wrong`), `feedback`, `mastery` |
| POST `/api/twin/{id}/reveal` | G | | the same, plus `all[{line,correct,why,found}]` |
| POST `/api/cases` | G | `{topic_id}` | `{case_id,topic,person,role,opening,goals_total,goals_met,chat,report}` |
| POST `/api/cases/{id}/say` | G | `{text, language}` | the same after one turn; words about self-harm add `care` and are not kept |
| POST `/api/cases/{id}/finish` | G | | the same with `report`; moves mastery once |
| POST `/api/demo/seed` | G | | `{seeded:true, user_id, document_id, ...}` resets the demo student with the sample notes |
| GET `/api/dashboard` | G | | see 5.3.1 |
| GET `/api/topics/{id}` | G | | `{topic_id, topic_name, document_id, mastery, notes:[{heading,text}], notes_are_related, open_misconceptions:[{misconception_text,severity}], question_count}` |

**5.3.1 Dashboard** (one payload for Notes, Progress and the library):
`mastery:[{topic_id, topic_name, document_id, document, mastery_score, confidence_score}]` (grouped by document, newest first),
`weak_topics` (mastery under 60, weakest first), `alerts:[{type:"misconception"|"weak_topic", severity, topic, message}]`,
`mission` (or null), `quiz_history` (last 20 answers), `progress:[{attempt_id,topic_id,topic_name,mastery_before,mastery_after,is_correct,answered_at}]`
(oldest first, for the chart), `misconceptions_resolved`, `learner_state` (last 10 tone readings), `agent_log:[{agent_name,observation,decision,action_taken,confidence,created_at}]`
(the "why the tutor did that" list), `mistakes:[{topic,text,resolved,detected_at}]`.

#### 5.4 Today, plan, map, history
| GET `/api/today` | G | | `{date, name, streak, week:[7 booleans, oldest first, today last], cards_total, has_notes, due:[{topic_id,topic,mastery,overdue_days}], plan:[{kind:"revise"\|"learn"\|"test", topic_id, topic, minutes, reason}], plan_minutes, last_session:{mode,mode_name,topic,turns,date}\|null, exam_date, exam_days_left, cards_due}` |
|---|---|---|---|
| GET `/api/plan` | G | | `{exam_date\|null, minutes_per_day, plan:{days_left, unscheduled, days:[{date, items:[...]}]}\|null}` |
| PUT `/api/plan` | G | `{exam_date:"YYYY-MM-DD", minutes_per_day:15-240}` | same as GET (400 if the date is not after today) |
| DELETE `/api/plan` | G | | same |
| GET `/api/concept-map` | G | | `{nodes:[{id,topic,document_id,mastery}], links:[{source,target,weight}]}` |
| GET `/api/history` | G | | `{vivas:[{id,topic,marks,out_of,strengths,improve,finished_at}], debates:[{id,topic,motion,tutor_side,style,winner,student_score,tutor_score,strength,improve,finished_at}]}` |
| GET `/api/boards` | G | | `{boards:[board cards drawn today]}` (study pack) |
| POST `/api/missions/generate` | G | | `{mission_id,topic_id,topic,mission_title,duration_minutes,priority,reason,tasks:[..]}` |

#### 5.5 Quiz, flashcards
| POST `/api/quiz/generate` | G | `{topic_id, count 1-20, difficulty}` | `{questions:[{question_id,topic_id,topic,question,options:["A. ..",..],difficulty}]}` (never the answer) |
|---|---|---|---|
| POST `/api/quiz/submit` | G | `{question_id, student_answer, confidence?}` | `{is_correct, chosen, correct_answer, explanation, topic, topic_id, misconception:{label,text,severity,source}\|null, misconceptions_resolved, confidence_used, mastery_before, mastery_after, recommended_action, attempt_id}`; if the answer cannot be mapped to A-D: `{unclear:true, message}` |
| GET `/api/flashcards?topic_id=` | G | | `{cards:[{id,topic_id,topic,front,back,source:"notes"\|"mistake"\|"own",box,due_on}]}` |
| POST `/api/flashcards/generate` | G | `{topic_id}` | `{cards}` (replaces that topic's note and mistake cards, keeps the student's own; slow, calls Gemini) |
| POST `/api/flashcards` | G | `{topic_id, front, back}` | `{cards}` of the topic |
| PUT / DELETE `/api/flashcards/{id}` | G | `{front, back}` / none | `{cards}` of the topic; a fixed card becomes `own` |
| GET `/api/flashcards/due` | G | | `{cards:[...]}` due today |
| POST `/api/flashcards/{id}/review` | G | `{knew: bool, hard?: bool}` | `{id, box, due_on, due_count}`. Got it (`knew`) moves up a box, Again resets to box 0, Hard (`knew:false, hard:true`) steps back one box |
| POST `/api/flashcards/reset` | G | | `{due_count}`: every card comes back as new, due now |

#### 5.6 Ask and doubts
| POST `/api/tutor/ask` | G | `{question (max 2000), language:"english"\|"hindi"\|"hinglish", document_id?}` | `{answer, follow_up_question, source_topic, source_document, grounded: bool, doubt_id, sources:[{document,topic,heading,text}] (the 2 best passages), terms:[question words to highlight], searched (passages searched), ms (search time), match:"strong"\|"partial"\|"none"}` (`grounded:false` means "not in your notes") |
|---|---|---|---|
| GET `/api/doubts?q=` | G | | `{doubts:[{id,question,answer,follow_up,topic,grounded,created_at}], total, query}` every word of `q` must match |
| DELETE `/api/doubts/{id}`, DELETE `/api/doubts` | G | | `{deleted}` / `{cleared}` |

#### 5.6A Study time (all G)
| GET `/api/study-time` | | today and this week: `{date, goal_minutes, today:{minutes, subjects}, week:{days:[7 of {date,minutes}], minutes, subjects, last_week_minutes (same days)}, last_week_total}` |
|---|---|---|
| POST `/api/study-time` | `{now, stretches:[{id,start,end,subject_id?,topic_id?}], live?}` | `{saved:[ids], refused:[ids]}`; `live` tells groups whether the clock is running |
| POST `/api/study-time/by-hand` | `{day, minutes, subject_id?, topic_id?}` | same as GET (only the last 60 days) |
| PUT `/api/study-time/goal` | `{minutes 15-960}` | same as GET |
| GET `/api/study-time/month?month=` · `/day?day=` · `/week?start=` | | the diary and the weekly report |
| PUT, DELETE `/api/study-time/{id}` | `{minutes}` | change or delete a timer or hand entry |

#### 5.7 Mock exam, badges
| POST `/api/mock-exam/start` | G | `{count 3-30, minutes 3-90}` | `{exam_id, minutes, total, questions:[{position,question_id,topic,question,options}]}` weakest topics first |
|---|---|---|---|
| POST `/api/mock-exam/{id}/submit` | G | `{answers:{"1":"A","2":"C"}}` (missing = unanswered) | report (below). Handing in more than 2 minutes late grades nothing. Submitting twice returns the same report |
| GET `/api/mock-exam/{id}` | G | | report: `{exam_id, finished, minutes, seconds, correct, total, percent, answered, topics:[{topic,topic_id,correct,total}], weak_topics:[..], review:[{position,topic,question,answer,correct,is_correct,options,explanation}], started_at}` |
| GET `/api/mock-exams` | G | | `{exams:[{exam_id,minutes,total,correct,percent,seconds,started_at}]}` last 20 |
| GET `/api/badges` | G | | `{badges:[{id,title,description,icon,earned,progress,goal}], earned, total}` (15, fixed order) |

#### 5.8 Groups and challenges (all U)
| GET `/api/groups` | | `{groups:[{id,name,code,members,owner}]}` |
|---|---|---|
| POST `/api/groups` | `{name}` | group detail |
| POST `/api/groups/join` | `{code}` | group detail (case and spaces ignored) |
| GET `/api/groups/{id}` | | `{id,name,code,owner, leaderboard:[{rank,name,you,points,correct,answers,cards,sessions,streak,mastery}], notes:[{document_id,file_name,topics,shared_by,mine,added,shared_at}], points:{correct,answer,card,session}}` |
| DELETE `/api/groups/{id}/members/me` | | `{left, groups}`; the last member out removes the group; ownership passes to the longest-standing member |
| POST `/api/groups/{id}/notes` | `{document_id}` | group detail (share my notes) |
| DELETE `/api/groups/{id}/notes/{doc}` | | group detail (only the sharer or the owner) |
| POST `/api/groups/{id}/notes/{doc}/add` | | `{document_id, topics, already}` copies topics, passages, vectors and questions into my library |
| POST `/api/challenges` | `{topic_id}` | `{code, topic, mine, played, total, standings}` |
| GET `/api/challenges` | | `{challenges:[{code,topic,created_at,players}]}` mine |
| GET `/api/challenges/{code}` | | `{code,topic,played,total,questions:[{position,question,options}]}` (no answers) |
| POST `/api/challenges/{code}/play` | `{answers:{"1":"A"}, seconds}` | result (below); one try each |
| GET `/api/challenges/{code}/result` | | `{code,topic,mine,played,total, standings:[{rank,name,you,correct,total,seconds}], review:[{position,question,options,correct}]}` standings and review appear only after you have played |

### 6. Voice WebSocket: `/ws/voice`

#### 6.1 Connect
`ws(s)://<api>/ws/voice?token=<token>&lang=hinglish&tutor=mentor|senior&mode=free|learn|test|revise|viva|debate|case&topic_id=N`
plus for debates `&side=for|against&motion=<up to 200 chars>&style=tough|friendly` (`side` is the side **Eklavya** argues), and `&resume=<id>` to
pick a dropped call up again. `&about=week` (with `tz`) starts a free talk about the student's study week. No `token` means the demo student. Modes other than `free` need `topic_id`. The student needs notes first.

#### 6.2 Audio (binary frames)
- Browser to server: mic audio, PCM16 mono **16 kHz**, small chunks (about 20 to 40 ms). Capture with an AudioWorklet, `echoCancellation`, `noiseSuppression`, `autoGainControl`.
- Server to browser: tutor audio, PCM16 mono **24 kHz**; queue the chunks for gap-free playback. When `interrupted` arrives, drop everything queued (barge-in).
- Create the AudioContexts inside the click that starts the call (browsers block them otherwise).

#### 6.3 Browser to server (JSON text frames)
`{"type":"user_text","text":"..."}` typed turn or a tapped quiz option letter · `{"type":"photo","mime":"image/jpeg|png|webp","data":"<base64>","note":""}` (under 4 MB; shrink first) ·
`{"type":"audio_stream_end"}` · `{"type":"end"}` (the student ended the call; the call can then not be resumed).

#### 6.4 Server to browser (JSON text frames, unknown types must be ignored)
| `type` | Fields |
|---|---|
| `session` | `id`: token for resuming this call |
| `transcript` | `role` ("user"\|"tutor"), `text`, `final`, `replace?`. A non-final event with `replace:true` carries the whole turn so far (replace the bubble); `final:true` carries the finished turn; a final with empty text means "drop that bubble" |
| `phase` | `phase` (teaching, test, summary, revise, viva, debate), `topic`; debate also `side, motion, style` |
| `quiz_question` | `question_id, topic, question, options[], number?, total?` (never the answer) |
| `mastery` | `topic, before, after, is_correct, misconception:{label,text,severity}\|null, misconceptions_resolved, chosen, correct_answer, question_id, retry` |
| `test_summary` | `topic, correct, total, mastery_before, mastery_after, misconceptions[], resolved` (can be re-sent if the last answer is retried) |
| `mission` | `title, duration_minutes, priority, reason, tasks[]` |
| `emotion` | `topic, confusion, confidence, frustration` (0 to 1), `note` |
| `board` | `kind:"formula"` `{title, formula, items[], result}` · `"steps"` `{title, items[], highlight}` · `"table"` `{title, headers[], rows[][]}`. Same title and kind again means update that card |
| `viva_question` | `number, total, question, seconds, topic` |
| `viva_mark` | `number, mark, out_of, feedback, mastery_before, mastery_after` |
| `case_start` | `person, role, opening, total` (goals) |
| `case_goal` | `met, total` |
| `case_report` | `marks, out_of, percent, met[{text,marks,quote}], missed[{text,marks}]` |
| `viva_report` | `topic, marks, out_of, percent, strengths, improve, answers[{question,mark,feedback}]` |
| `debate_score` | `round, evidence, logic, rebuttal, strength, note, average` |
| `debate_verdict` | `winner ("student"\|"eklavya"\|"draw"), student_score, eklavya_score, strength, improve, rounds` |
| `interrupted`, `turn_complete` | no fields |
| `reconnecting` | `attempt`: Gemini's side dropped; the server is retrying by itself. Keep the call UI, show a small notice |
| `error` | `code, retryable, message` (English fallback; write your own copy per code) |

Tools the tutor can call, per mode (the UI never calls these): `search_notes`, `report_learner_state`, `show_board` (all modes); learn/test/free also
`ask_quiz_question`, `grade_answer`, `get_mission`; viva also `ask_viva_question`, `mark_viva_answer`, `finish_viva`; debate also `score_argument`, `finish_debate`.

#### 6.5 Error codes (`error.code`)
`upstream_unavailable` (retryable), `quota` (retryable), `not_configured`, `session_limit` (14 minutes total, then start a new call), `bad_photo`, `need_notes`, `need_topic`.
A transport close that is not code 1000 and not caused by the student is a **lost connection**: offer Reconnect.

#### 6.6 Dropped calls
- If Gemini's side drops, the server reconnects once by itself and tells the tutor where the quiz, viva or debate was. The browser only sees `reconnecting`.
- If the browser's side drops, reconnect with `&resume=<the last session id>`. The server restores the questions asked, graded results, viva marks and debate
  rounds (kept 10 minutes, usable once, same student only). Keep the quiz/viva/debate on screen while reconnecting, and **re-send the last answer** if no
  `mastery`/`viva_mark`/`debate_score` arrived for it.

#### 6.7 Language and personality
The language (`lang`) and tutor (`tutor`) are fixed per call. Hinglish is Hindi in Roman letters only. The tutor addresses everyone as "aap",
never assumes gender and never says bhai/yaar/dost. These rules live in `backend/app/prompts/` (`persona_eklavya.md`, `persona_examiner.md`,
`persona_debater.md`, `language_rules.md`, `debate_plan.md`, `misconception_taxonomy.md`) and are not the frontend's concern.

### 7. Rules and numbers (so a UI can explain them)

- **Mastery** per topic starts at 50. Right: `+15 x (1 - mastery/100)`. Wrong: `-10 x confidence`. Clamped 0 to 100. Confidence comes from the
  tutor's tone reading (default 0.5). A confident wrong answer is a stronger misconception: confidence at least 0.7 means severity "high", 0.4 "medium", else "low".
- **Misconceptions** have a label from a fixed list (`prompts/misconception_taxonomy.md`) and are marked resolved when that topic is next answered right.
- **Revision spacing**: topic mastery under 40 returns after 1 day, under 60 after 2, under 75 after 4, under 90 after 7, otherwise 14. Never-practised topics are "new", not "due".
- **Streak**: consecutive days with an answer (typed or written), a voice session with turns, a flashcard review, or 15 minutes of study time; a streak survives until the day is over.
- **Study timer**: a stretch under 30 seconds is dropped; after 3 hours a running stopwatch asks "Still studying?"; a stretch over 12 hours or older than 60 days is refused.
- **Flashcards**: Leitner boxes 0 to 5 returning after 0, 1, 3, 7, 14, 30 days. Knew it moves up one box, did not know resets to 0.
- **Viva**: 5 questions, 0 to 2 marks each in half marks, total out of 10. An answer that does not address the question scores 0. At least 1 mark counts as "right" for mastery.
- **Debate**: each student argument gets evidence, logic, rebuttal (0 to 10) and their mean; the verdict is a draw when the final scores are within 0.5.
- **Focused test** (learn/test): 3 distinct questions, graded server-side; revise has 2. Typing "A" to "D" or the option text answers a quiz question.
- **Mock exam**: weakest topics first, an unanswered question counts wrong and does not move mastery, a topic under 60% shows as "work on next".
- **Group points** (rolling 7 days): 10 per right answer, 2 per other answer, 1 per flashcard review, 5 per voice session with turns. Group limits: 10 groups per person, 50 members.
- **Badges** (id: how to earn): first-notes (1 document), first-answer, sharp-50 (50 right), streak-3/7/30, mastered-1/5 (a topic at 80%), viva, debate-win, cards-25, mock-80 (80% on 5+ questions),
  curious (10 doubts), team (join a group), challenger (win a challenge). They are computed on request, nothing is stored.
- **Reminder text** is built from Today: topics due, cards to review, or the streak to keep.

### 8. Data model (tables)

`users` (id, name, email unique, preferred_language, daily_study_minutes, target_exam_date, password_hash, google_sub, remind_push, remind_email, last_reminded_on) ·
`documents` (user_id, file_name, copied_from) · `topics` · `chunks` · `chunk_embeddings` · `learner_mastery` (user, topic, score, confidence; unique pair) ·
`quiz_questions` (options JSON, correct letter, explanation, per-wrong-option misconceptions JSON) · `quiz_attempts` · `misconceptions` · `study_missions` · `agent_logs` ·
`learner_state` · `voice_sessions` · `transcripts` · `vivas` + `viva_answers` · `debates` + `debate_rounds` · `boards` (whiteboard JSON) · `flashcards` (box, due_on, reviewed_at) ·
`password_resets` (hashed token, expiry) · `push_subscriptions` · `doubts` · `mock_exams` + `mock_exam_items` · `study_groups` + `group_members` + `group_documents` ·
`challenges` (questions JSON including answers, server-side only) + `challenge_attempts`.
Timestamps are UTC text (`YYYY-MM-DD HH:MM:SS`); the API turns them into the student's own calendar day with `X-Timezone`.

### 10. Gotchas learned the hard way

1. **Never put `backdrop-filter` (or `filter`, `transform`) on a parent of a `position: fixed` element**: it becomes the containing block. This put the phone tab bar at the top. Put the blur on a pseudo-element.
2. **Transcripts**: a non-final `transcript` with `replace:true` is the whole turn so far. Appending it duplicates text ("Hello! Aaj kaunsaHello! Aaj kaunsa…"). A turn that ends with empty text must remove its bubble.
3. **Do not show provider text**. Show your own sentence per `error.code`. The HTTP `error` string is already plain; the WebSocket `message` is an English fallback.
4. **Typed answers and quiz taps** are just `user_text` (for example "B"). If the call is down, keep the answer and send it after reconnecting.
5. **Photos**: shrink before sending (the old client uses `services/photo.js`); the voice call takes the image as a normal turn.
6. **Phones**: seven tabs at 390 px work as a bottom bar with short labels; the top bar needs icon-only buttons and compact selectors to stay on one row; there must be no sideways scroll. Give the page bottom padding for the fixed bar plus the safe-area inset.
6b. **Do not name two CSS variables the same**: `--rail` was once both a colour and a width, and the colour silently disappeared (the phone bar turned transparent). Widths use `--rail-w`.
6c. **A fixed-position child needs a parent with no filter**, see 1. The intro and the first-run guide must not open at the same time: the guide waits for the intro (`intro.whenDone`).
7. **The free Render backend sleeps**; the first request takes up to a minute. Show a calm "waking up" state, not an error.
8. **Slow endpoints** (30 s or more): uploads, link import, flashcard generation, mock exam start, challenge create, demo seed, mission generate. Show progress and disable the button.
9. **A 401 on any REST call with a token** means sign out and reload (the old client does exactly this).
10. **Push** needs permission, a service worker and HTTPS; it cannot be tested in headless browsers. Google sign-in needs `GOOGLE_CLIENT_ID` on the server.
11. **Voice sessions are capped at 14 minutes**; the cap counts across reconnects and ends with `session_limit`.
12. **Hindi**: only the labels in `js/lib/strings.js` are translated (tab names, the phone bar, rail, search, notes); the newer screens' own text (Today hero and route, study modes, Ask, flashcard review, Groups, mock exam, challenges) is still English.

