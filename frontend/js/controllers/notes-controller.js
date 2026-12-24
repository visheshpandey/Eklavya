// Everything about the student's notes: load demo/own notes, refresh the dashboard, open a topic.
// Failures never throw out of here: they are reported through the notifier.
import { actions } from '../state/actions.js';

/**
 * @param {object} deps
 * @param {*} deps.store
 * @param {typeof import('../services/api-client.js').backend} deps.backend
 * @param {ReturnType<typeof import('./notifier.js').createNotifier>} deps.notifier
 * @param {number} deps.userId
 * @param {() => void} deps.endSession stops any running voice session before notes change
 * @param {(result: {topics_found: {id: number, topic_name: string}[]}, name: string) => void} [deps.onUploaded] called after notes were added from a file
 */
export function createNotesController({ store, backend, notifier, userId, endSession, onUploaded = () => {} }) {
  let demoLoad = null;   // the demo load in progress, if any
  async function loadDashboard() {
    const dashboard = await backend.dashboard(userId);
    store.dispatch(actions.dashboardLoaded(dashboard));
    await refreshOpenTopic();
    return dashboard;
  }

  /** Keep the open topic card current (mastery, open mistakes) as answers change them. */
  async function refreshOpenTopic() {
    const topicId = store.getState().selectedTopicId;
    if (topicId == null) return;
    try {
      store.dispatch(actions.topicLoaded(await backend.topic(topicId, userId)));
    } catch {
      // the card keeps its last values; the dashboard refresh itself succeeded, so do not raise an error for this
    }
  }

  async function guarded(task) {
    store.dispatch(actions.bannerSet(null));   // a new action starts clean: the last error is not shown any more
    try {
      await task();
      return true;
    } catch (err) {
      notifier.error(err);
      return false;
    }
  }

  return {
    refresh: () => guarded(loadDashboard),

    /** One demo load at a time: a second click while it is running joins the first instead of loading twice. */
    loadDemo: ({ quiet = false } = {}) => (demoLoad ??= guarded(async () => {
      endSession();
      await backend.seedDemo(userId);
      store.dispatch(actions.notesReset());
      await loadDashboard();
      if (!quiet) notifier.success('Demo notes loaded. Tap a topic to start learning.');
    }).finally(() => { demoLoad = null; })),

    /** Notes from a YouTube video or a web article. Resolves true when the notes were added. */
    importLink: (url, subjectId) => guarded(async () => {
      endSession();
      const result = await backend.importLink(url, subjectId);
      store.dispatch(actions.notesReset());
      await loadDashboard();
      notifier.success(`Found ${result.topics_found.length} topics in that link. Tap one to start.`);
    }),

    uploadFile: (file, subjectId) => guarded(async () => {
      endSession();
      const result = await backend.uploadDocument(file, userId, subjectId);
      store.dispatch(actions.notesReset());
      await loadDashboard();
      notifier.success(`Found ${result.topics_found.length} topics in ${file.name}. Tap one to start.`);
      onUploaded(result, file.name);
    }),

    /** Notes the student pasted. Resolves true when they were added. */
    pasteText: (text, subjectId) => guarded(async () => {
      endSession();
      const result = await backend.uploadText(text, userId, subjectId);
      store.dispatch(actions.notesReset());
      await loadDashboard();
      notifier.success(`Found ${result.topics_found.length} topics in your pasted notes. Tap one to start.`);
      onUploaded(result, 'your pasted notes');
    }),

    /** Remove one notes document and the progress on its topics. */
    removeDocument: (documentId) => guarded(async () => {
      endSession();
      await backend.deleteDocument(documentId, userId);
      store.dispatch(actions.notesReset());
      await loadDashboard();
      notifier.info('Notes removed.');
    }),

    /** Rename a file or a topic, or remove a topic: then the list and the open topic are read again. */
    change: (task, removedTopic) => guarded(async () => {
      await task(backend);
      if (removedTopic != null && store.getState().selectedTopicId === removedTopic) { endSession(); store.dispatch(actions.notesReset()); }
      await loadDashboard();
    }),

    openTopic: (topicId) => guarded(async () => {
      store.dispatch(actions.topicSelected(topicId));
      store.dispatch(actions.topicLoaded(await backend.topic(topicId, userId)));
    }),
  };
}
