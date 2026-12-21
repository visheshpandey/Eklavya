import { SESSION_MODE } from './protocol.js';

export const ORDER = { [SESSION_MODE.LEARN]: ['teaching', 'test', 'summary'], [SESSION_MODE.TEST]: ['test', 'summary'],
  [SESSION_MODE.REVISE]: ['revise', 'test', 'summary'] };

/**
 * Which step is current: -1 if the session has no steps; the index of the phase on screen; and once the summary card is
 * shown the lesson is over, so every step (the last one too) counts as done and none is current.
 */
export function currentStep(steps, session) {
  if (!steps) return -1;
  return session.summary ? steps.length : steps.indexOf(session.phase?.phase ?? steps[0]);
}
