import { useRef } from 'react';
import { actions, store } from '../core.js';
import { useSelector, useT } from '../hooks.js';
import { selectView } from '../../js/state/selectors.js';
import { dueCount } from '../../js/lib/cards.js';
import { TABS, PHONE_ORDER } from '../tabs.js';
import { Icon } from './Icon.jsx';

const select = (view) => store.dispatch(actions.viewChanged(view));

/** A WAI-ARIA tablist: click, arrow keys, Home and End. `phone` renders the bottom bar instead of the rail. */
export function Tabs({ phone = false }) {
  const view = useSelector(selectView);
  const due = useSelector(dueCount);
  const { t } = useT();
  const list = useRef(null);
  const tabs = phone ? PHONE_ORDER.map((v) => TABS.find((tab) => tab.view === v)) : TABS;

  const onKeyDown = (event) => {
    const buttons = [...list.current.querySelectorAll('[role="tab"]')].filter((b) => b.offsetParent !== null);
    const index = buttons.indexOf(document.activeElement);
    if (index < 0) return;
    const next = buttons[(index + 1) % buttons.length];
    const previous = buttons[(index - 1 + buttons.length) % buttons.length];
    const target = { ArrowRight: next, ArrowDown: next, ArrowLeft: previous, ArrowUp: previous, Home: buttons[0], End: buttons[buttons.length - 1] }[event.key];
    if (!target) return;
    event.preventDefault();
    target.focus();
    select(target.dataset.view);
  };

  const prefix = phone ? 'mtab' : 'tab';
  const body = (
    <div ref={list} className={phone ? undefined : 'rail-nav'} role="tablist" aria-orientation={phone ? undefined : 'vertical'} aria-label="Sections" onKeyDown={onKeyDown}>
      {tabs.map((tab) => (
        <button key={tab.view} id={`${prefix}-${tab.view}`} className={phone ? 'mtab' : 'rtab'} role="tab" type="button" data-view={tab.view}
          aria-controls={`panel-${tab.view}`} aria-selected={view === tab.view} tabIndex={view === tab.view ? 0 : -1} onClick={() => select(tab.view)}>
          {phone
            ? <><Icon name={tab.icon} size={20} /><span>{t(tab.phone)}</span></>
            : <><span className="rtab-label"><Icon name={tab.icon} size={18} /><span>{t(tab.label)}</span></span>
              {tab.view === 'flashcards' && due > 0 && <span className="count" aria-label="cards due">{due}</span>}</>}
        </button>
      ))}
    </div>
  );
  return phone
    ? <nav id="mtabs" className="mnav" aria-label="Sections (phone)">{body}</nav>
    : <nav id="tabs" className="rail-nav" aria-label="Sections">{body}</nav>;
}
