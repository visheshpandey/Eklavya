// Names shared with the backend (see docs/CODEBASE.md, "WebSocket protocol").

/** Voice connection state shown by the orb. */
export const VOICE_STATUS = Object.freeze({
  IDLE: 'idle', CONNECTING: 'connecting', LISTENING: 'listening', SPEAKING: 'speaking',
});

/** JSON messages the server sends on /ws/voice. */
export const SERVER_EVENT = Object.freeze({
  TRANSCRIPT: 'transcript', EMOTION: 'emotion', PHASE: 'phase', QUIZ_QUESTION: 'quiz_question',
  TEST_SUMMARY: 'test_summary', MASTERY: 'mastery', MISSION: 'mission',
  BOARD: 'board', CARE: 'care', VIVA_QUESTION: 'viva_question', VIVA_MARK: 'viva_mark', VIVA_REPORT: 'viva_report',
  CASE_START: 'case_start', CASE_GOAL: 'case_goal', CASE_REPORT: 'case_report',
  DEBATE_SCORE: 'debate_score', DEBATE_VERDICT: 'debate_verdict',
  INTERRUPTED: 'interrupted', TURN_COMPLETE: 'turn_complete', ERROR: 'error',
  SESSION: 'session', RECONNECTING: 'reconnecting',
  CONNECTION_LOST: 'connection_lost',   // made by the voice client itself when the socket closes without the student ending the call
});

/** What the tutor does when a session starts. REVISE: 5-minute spaced revision. VIVA: oral exam with marks.
 * DEBATE: the student argues against the tutor on a topic. */
export const SESSION_MODE = Object.freeze({ FREE: 'free', LEARN: 'learn', TEST: 'test', REVISE: 'revise', VIVA: 'viva', DEBATE: 'debate', CASE: 'case' });

/** Tutor languages (the selector in the top bar); the interface itself is shown in English or Hindi. */
export const LANGUAGES = Object.freeze({ HINGLISH: 'hinglish', ENGLISH: 'english', HINDI: 'hindi' });
