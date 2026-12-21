// The seven sections, in the order the rail shows them. `phone` is the shorter label the bottom bar uses.
export const TABS = [
  { view: 'today', icon: 'house', label: 'tab.today', phone: 'm.today' },
  { view: 'library', icon: 'notebook', label: 'tab.notes', phone: 'm.notes' },
  { view: 'study', icon: 'chalkboard-teacher', label: 'tab.study', phone: 'm.study' },
  { view: 'ask', icon: 'chats-circle', label: 'tab.ask', phone: 'm.ask' },
  { view: 'progress', icon: 'chart-line-up', label: 'tab.progress', phone: 'm.progress' },
  { view: 'flashcards', icon: 'cards', label: 'tab.flashcards', phone: 'm.cards' },
  { view: 'groups', icon: 'student', label: 'tab.groups', phone: 'm.groups' },
];
// The phone bar lists Cards before Progress.
export const PHONE_ORDER = ['today', 'library', 'study', 'ask', 'flashcards', 'progress', 'groups'];
