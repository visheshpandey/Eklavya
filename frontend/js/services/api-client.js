// HTTP access to the backend. Gemini is called by the backend only; the browser never sees a key.
import { API_BASE } from '../lib/config.js';
import { authToken, getGuestToken, getToken, saveGuestToken, signOut } from '../lib/session.js';
import { MESSAGES, warmup } from '../lib/warmup.js';

/** Any failed request. `code` is the backend's machine code ("not_found", "llm_unavailable", ...) or "network". */
export class ApiError extends Error {
  constructor(message, { status = 0, code = 'error', fields = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

/** The browser's timezone, e.g. "Asia/Kolkata". */
function timezone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; }
}

let guestRequest = null;
let guestRetryMs = 1500;
/** (for tests) how long to wait between the 3 tries of creating a guest */
export const setGuestRetryMs = (ms) => { guestRetryMs = ms; };
let rateLimited = () => {};
/** Called with {message, waitSeconds} when the server says the student is going too fast (429 rate_limited): core.js shows a toast. */
export const onRateLimited = (handler) => { rateLimited = handler; };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/**
 * Every browser that is not signed in gets its own private guest before its FIRST call (the login screen's calls too), so nothing it asks
 * or changes is ever the shared demo account's. Asked up to 3 times; if that fails, calls are refused with the calm "server is taking
 * longer" message instead of being sent without an identity (which the server would answer as the shared demo account).
 */
function ensureGuest() {
  if (getToken() || getGuestToken()) return null;
  guestRequest ??= (async () => {
    for (let attempt = 0; attempt < 3 && !getGuestToken(); attempt++) {
      try {
        const res = await fetch(`${API_BASE}/api/guest`, { method: 'POST' });
        const data = res.ok ? await res.json() : null;
        if (data?.token) saveGuestToken(data.token);
      } catch { /* try again */ }
      if (!getGuestToken() && attempt < 2) await sleep(guestRetryMs);
    }
  })().finally(() => { guestRequest = null; });   // a failure is asked again by the next call
  return guestRequest;
}
const inBrowser = () => typeof window !== 'undefined' && typeof document !== 'undefined';

const OFFLINE = 'You are offline. Connect to the internet and try again.';

async function request(path, { method = 'GET', json, form } = {}) {
  if (inBrowser() && globalThis.navigator?.onLine === false) throw new ApiError(OFFLINE, { code: 'network' });   // no network at all: say so now, the saved copy can stand in
  await warmup.settled();   // a sleeping server is woken first (at most about a minute), so nothing fails with a raw error while it starts
  await ensureGuest();
  if (inBrowser() && !authToken()) throw new ApiError(MESSAGES.slow, { code: 'network' });   // never send a call with no identity: it would be the shared demo's
  const options = { method, headers: {} };
  const token = authToken();
  if (token) options.headers.authorization = `Bearer ${token}`;
  options.headers['x-timezone'] = timezone();   // "today" and streaks follow the student's own calendar
  if (json) { options.headers['content-type'] = 'application/json'; options.body = JSON.stringify(json); }
  if (form) options.body = form;

  let response;
  try {
    response = await fetch(API_BASE + path, options);
  } catch {
    throw new ApiError(MESSAGES.slow, { code: 'network' });   // the server is not answering: the same calm message as the banner, never a raw error
  }

  let data = null;
  try { data = await response.json(); } catch { /* body was not JSON */ }

  if (response.status === 401 && token && !path.startsWith('/api/auth/')) {   // an expired or invalid login: back to the login screen
    if (getToken()) signOut();   // a login ran out: back to the login screen
    else saveGuestToken(null);   // an old guest was cleared: this browser simply starts as a new one
    globalThis.location?.reload();
  }
  if (response.status === 429 && data?.code === 'rate_limited') {
    rateLimited({ message: data.error, waitSeconds: Number(response.headers?.get?.('retry-after')) || 60 });
  }
  if (!response.ok) {
    throw new ApiError(data?.error || ([502, 503, 504].includes(response.status) ? MESSAGES.slow : `Request failed (${response.status})`),
      { status: response.status, code: data?.code || 'http_error', fields: data?.fields ?? null });
  }
  if (data === null) throw new ApiError('The server sent an unreadable response.', { status: response.status, code: 'bad_response' });
  return data;
}

/** One method per backend endpoint. */
export const backend = {
  signup: (body) => request('/api/auth/signup', { method: 'POST', json: body }),
  login: (body) => request('/api/auth/login', { method: 'POST', json: body }),
  me: () => request('/api/auth/me'),
  authConfig: () => request('/api/auth/config'),
  google: (credential, bringGuest = false) => request('/api/auth/google', { method: 'POST', json: { credential, bring_guest: bringGuest } }),
  forgotPassword: (email) => request('/api/auth/forgot', { method: 'POST', json: { email } }),
  resetPassword: (token, password) => request('/api/auth/reset', { method: 'POST', json: { token, password } }),
  changePassword: (currentPassword, newPassword) => request('/api/auth/password', { method: 'POST', json: { current_password: currentPassword, new_password: newPassword } }),
  deleteAccount: (password, confirm) => request('/api/auth/delete', { method: 'POST', json: { password, confirm } }),
  reminders: () => request('/api/reminders'),
  saveReminders: (changes) => request('/api/reminders', { method: 'PUT', json: changes }),
  pushSubscribe: (subscription) => request('/api/push/subscribe', { method: 'POST', json: subscription }),
  pushUnsubscribe: (subscription) => request('/api/push/unsubscribe', { method: 'POST', json: subscription }),
  testReminder: () => request('/api/reminders/test', { method: 'POST' }),
  dueCards: () => request('/api/flashcards/due'),
  reviewCard: (cardId, knew, hard = false) => request(`/api/flashcards/${cardId}/review`, { method: 'POST', json: { knew, hard } }),
  resetDeck: () => request('/api/flashcards/reset', { method: 'POST' }),
  importLink: (url, subjectId) => request('/api/import-link', { method: 'POST', json: { url, ...(subjectId ? { subject_id: subjectId } : {}) } }),
  subjects: () => request('/api/subjects'),
  lessons: () => request('/api/lessons'),
  lesson: (id) => request(`/api/lessons/${id}`),
  deleteLesson: (id) => request(`/api/lessons/${id}`, { method: 'DELETE' }),
  voiceMinutesLeft: () => request('/api/voice/minutes-left'),
  cramPlan: (hours, subjectId) => request('/api/cram', { method: 'POST', json: { hours, ...(subjectId ? { subject_id: subjectId } : {}) } }),
  revisionSheets: (subjectId) => request(`/api/revision-sheets/${subjectId}`),
  uploadPaper: (file, subjectId) => { const form = new FormData(); form.append('file', file); form.append('subject_id', String(subjectId)); return request('/api/papers/upload', { method: 'POST', form }); },
  paperText: (subjectId, text, title = '') => request('/api/papers/text', { method: 'POST', json: { subject_id: subjectId, text, title } }),
  paperAnalysis: (subjectId) => request(`/api/papers/${subjectId}`),
  deletePaper: (paperId) => request(`/api/papers/item/${paperId}`, { method: 'DELETE' }),
  twin: (topicId) => request('/api/twin', { method: 'POST', json: { topic_id: topicId } }),
  twinCheck: (twinId, line, fix) => request(`/api/twin/${twinId}/check`, { method: 'POST', json: { line, fix } }),
  twinReveal: (twinId) => request(`/api/twin/${twinId}/reveal`, { method: 'POST' }),
  newCase: (topicId) => request('/api/cases', { method: 'POST', json: { topic_id: topicId } }),
  caseSay: (caseId, text, language) => request(`/api/cases/${caseId}/say`, { method: 'POST', json: { text, language } }),
  caseFinish: (caseId) => request(`/api/cases/${caseId}/finish`, { method: 'POST' }),
  writtenQuestion: (topicId, marks) => request('/api/written/question', { method: 'POST', json: { topic_id: topicId, marks } }),
  writtenPaper: (subjectId, pattern) => request('/api/written/paper', { method: 'POST', json: { subject_id: subjectId, pattern } }),
  writtenAnswer: (questionId, answer, via = 'typed', seconds = null) => request(`/api/written/${questionId}/answer`, { method: 'POST', json: { answer, via, ...(seconds === null ? {} : { seconds }) } }),
  readAnswerPhoto: (blob) => { const form = new FormData(); form.append('file', blob, 'answer.jpg'); return request('/api/written/read-photo', { method: 'POST', form }); },
  report: (kind, refId, message = '') => request('/api/reports', { method: 'POST', json: { kind, ref_id: refId ?? null, message } }),
  createSubject: (name, examDate) => request('/api/subjects', { method: 'POST', json: { name, exam_date: examDate || null } }),
  changeSubject: (id, changes) => request(`/api/subjects/${id}`, { method: 'PATCH', json: changes }),
  deleteSubject: (id) => request(`/api/subjects/${id}`, { method: 'DELETE' }),
  addUnit: (subjectId, name) => request(`/api/subjects/${subjectId}/units`, { method: 'POST', json: { name } }),
  deleteUnit: (unitId) => request(`/api/units/${unitId}`, { method: 'DELETE' }),
  setTopicUnit: (topicId, unitId) => request(`/api/topics/${topicId}/unit`, { method: 'PUT', json: { unit_id: unitId } }),
  moveDocument: (documentId, subjectId) => request(`/api/documents/${documentId}/subject`, { method: 'PUT', json: { subject_id: subjectId } }),
  saveProfile: (course, semester, more = {}) => request('/api/profile', { method: 'PUT', json: { course, semester, ...more } }),   // more: name, field, likes
  profile: () => request('/api/profile'),
  search: (q) => request(`/api/search?q=${encodeURIComponent(q)}`),
  exportData: () => request('/api/me/export'),
  eraseGuest: () => request('/api/me/erase', { method: 'POST' }),
  addCard: (topicId, front, back) => request('/api/flashcards', { method: 'POST', json: { topic_id: topicId, front, back } }),
  editCard: (cardId, front, back) => request(`/api/flashcards/${cardId}`, { method: 'PUT', json: { front, back } }),
  deleteCard: (cardId) => request(`/api/flashcards/${cardId}`, { method: 'DELETE' }),
  renameDocument: (documentId, name) => request(`/api/documents/${documentId}`, { method: 'PUT', json: { name } }),
  renameTopic: (topicId, name) => request(`/api/topics/${topicId}`, { method: 'PUT', json: { name } }),
  removeTopic: (topicId) => request(`/api/topics/${topicId}`, { method: 'DELETE' }),
  askPhoto: (blob, question, language) => { const form = new FormData(); form.append('file', blob, 'doubt.jpg'); form.append('question', question); form.append('language', language); return request('/api/tutor/ask-photo', { method: 'POST', form }); },
  ask: (question, language, subjectId) => request('/api/tutor/ask', { method: 'POST', json: { question, language, ...(subjectId ? { subject_id: subjectId } : {}) } }),
  /** Test questions without the voice call: stored ones first, topped up by Gemini. Text mode uses these. */
  quizGenerate: (topicId, count) => request('/api/quiz/generate', { method: 'POST', json: { topic_id: topicId, count } }),
  quizSubmit: (questionId, answer) => request('/api/quiz/submit', { method: 'POST', json: { question_id: questionId, student_answer: answer } }),
  doubts: (query = '') => request(`/api/doubts${query ? `?q=${encodeURIComponent(query)}` : ''}`),
  deleteDoubt: (id) => request(`/api/doubts/${id}`, { method: 'DELETE' }),
  clearDoubts: () => request('/api/doubts', { method: 'DELETE' }),
  startMockExam: (count, minutes, subjectId) => request('/api/mock-exam/start', { method: 'POST', json: { count, minutes, ...(subjectId ? { subject_id: subjectId } : {}) } }),
  submitMockExam: (examId, answers) => request(`/api/mock-exam/${examId}/submit`, { method: 'POST', json: { answers } }),
  mockExams: () => request('/api/mock-exams'),
  badges: () => request('/api/badges'),
  studyTime: () => request('/api/study-time'),
  syncStudyTime: (body) => request('/api/study-time', { method: 'POST', json: body }),
  addStudyTime: (body) => request('/api/study-time/by-hand', { method: 'POST', json: body }),
  setStudyGoal: (minutes) => request('/api/study-time/goal', { method: 'PUT', json: { minutes } }),
  studyMonth: (month) => request(`/api/study-time/month?month=${month}`),
  studyDay: (day) => request(`/api/study-time/day?day=${day}`),
  studyWeek: (start = '') => request(`/api/study-time/week${start ? `?start=${start}` : ''}`),
  changeStudyEntry: (id, minutes) => request(`/api/study-time/${id}`, { method: 'PUT', json: { minutes } }),
  deleteStudyEntry: (id) => request(`/api/study-time/${id}`, { method: 'DELETE' }),
  shareHours: (groupId, on) => request(`/api/groups/${groupId}/share-hours`, { method: 'PUT', json: { on } }),
  groups: () => request('/api/groups'),
  createGroup: (name) => request('/api/groups', { method: 'POST', json: { name } }),
  joinGroup: (code) => request('/api/groups/join', { method: 'POST', json: { code } }),
  group: (id) => request(`/api/groups/${id}`),
  leaveGroup: (id) => request(`/api/groups/${id}/members/me`, { method: 'DELETE' }),
  shareNotes: (id, documentId) => request(`/api/groups/${id}/notes`, { method: 'POST', json: { document_id: documentId } }),
  unshareNotes: (id, documentId) => request(`/api/groups/${id}/notes/${documentId}`, { method: 'DELETE' }),
  addSharedNotes: (id, documentId) => request(`/api/groups/${id}/notes/${documentId}/add`, { method: 'POST' }),
  challenges: () => request('/api/challenges'),
  createChallenge: (topicId) => request('/api/challenges', { method: 'POST', json: { topic_id: topicId } }),
  openChallenge: (code) => request(`/api/challenges/${encodeURIComponent(code)}`),
  challengeResult: (code) => request(`/api/challenges/${encodeURIComponent(code)}/result`),
  playChallenge: (code, answers, seconds) => request(`/api/challenges/${encodeURIComponent(code)}/play`, { method: 'POST', json: { answers, seconds } }),
  dashboard: (userId) => request(`/api/dashboard?user_id=${userId}`),
  topic: (topicId, userId) => request(`/api/topics/${topicId}?user_id=${userId}`),
  deleteDocument: (documentId, userId) => request(`/api/documents/${documentId}?user_id=${userId}`, { method: 'DELETE' }),
  seedDemo: (userId) => request(`/api/demo/seed?user_id=${userId}`, { method: 'POST' }),
  today: (userId) => request(`/api/today?user_id=${userId}`),
  boardsToday: (userId) => request(`/api/boards?user_id=${userId}`),
  history: (userId) => request(`/api/history?user_id=${userId}`),
  plan: (userId) => request(`/api/plan?user_id=${userId}`),
  savePlan: (examDate, minutesPerDay, userId) => request('/api/plan', { method: 'PUT', json: { user_id: userId, exam_date: examDate, minutes_per_day: minutesPerDay } }),
  clearPlan: (userId) => request(`/api/plan?user_id=${userId}`, { method: 'DELETE' }),
  conceptMap: (userId) => request(`/api/concept-map?user_id=${userId}`),
  behindTheScenes: () => request('/api/behind-the-scenes'),
  masteryHistory: (userId) => request(`/api/mastery-history?user_id=${userId}`),
  flashcards: (topicId, userId) => request(`/api/flashcards?user_id=${userId}${topicId ? `&topic_id=${topicId}` : ''}`),
  makeFlashcards: (topicId, userId) => request('/api/flashcards/generate', { method: 'POST', json: { user_id: userId, topic_id: topicId } }),
  /** A PDF, PowerPoint, Word, Markdown or text file, or a photo of a page (the backend has Gemini read the photo). */
  uploadDocument: (file, userId, subjectId) => {
    const form = new FormData();
    form.append('user_id', String(userId));
    form.append('file', file);
    if (subjectId) form.append('subject_id', String(subjectId));
    return request('/api/upload-document', { method: 'POST', form });
  },
  /** Notes the student pasted as text. */
  uploadText: (text, userId, subjectId) => {
    const form = new FormData();
    form.append('user_id', String(userId));
    form.append('text', text);
    if (subjectId) form.append('subject_id', String(subjectId));
    return request('/api/upload-document', { method: 'POST', form });
  },
};
