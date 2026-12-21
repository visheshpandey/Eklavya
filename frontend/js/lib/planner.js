// Exam planner wording.
const AGENT_LINE = {
  english: 'Eklavya plans from your weakest and fading topics, and re-plans by itself if you miss a day.',
  hindi: 'एकलव्य आपके कमज़ोर और भूलते विषयों से योजना बनाता है, और कोई दिन छूटे तो खुद नई योजना बना देता है।',
};

/** What the planner agent says about a re-plan: the sentence, or null when nothing was missed (pure, so it can be tested). */
export function replanNote(plan) {
  const text = plan?.replan?.message;
  return typeof text === 'string' && text.trim() ? text.trim() : null;
}

/** The one-line explanation shown under the title once there is a plan. */
export const agentLine = (language) => AGENT_LINE[language] ?? AGENT_LINE.english;
