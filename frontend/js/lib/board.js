// The whiteboard folds away during a test.
/** The board explains the answer, so it folds away while a test is running (phase 'test') and is back for the summary and afterwards. */
export const boardFoldedFor = (phase) => phase?.phase === 'test';
