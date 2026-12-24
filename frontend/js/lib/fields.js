// The fields of study Eklavya knows (the same keys as backend/app/domain/fields.py), with topics a student can start from.
export const FIELDS = Object.freeze({
  engineering: ['Deadlock', 'Binary search', "Ohm's law"],
  medicine: ['Krebs cycle', 'Anaemia', 'Cardiac cycle'],
  law: ['Article 21', 'Offer and acceptance', 'Negligence'],
  commerce: ['GST', 'Depreciation', 'Law of demand'],
  science: ['Photosynthesis', "Newton's laws", 'Mole concept'],
  arts: ['Revolt of 1857', 'Fundamental rights', 'Social stratification'],
  languages: ['Active and passive voice', 'Figures of speech', 'Sandhi'],
  government: ['Panchayati Raj', 'Monsoon', 'Union budget'],
  other: [],
});
const MIXED = ['Photosynthesis', 'Article 21', 'GST'];

/** Three topics to offer: the student's own field's, or a mix when the field is not known. */
export const exampleTopics = (field) => (FIELDS[field]?.length ? FIELDS[field] : MIXED);
/** The computer-science sample notes are only offered to computer students, and before anything is known. */
export const showsSamples = (field) => !field || field === 'engineering';
