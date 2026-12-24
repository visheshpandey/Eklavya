// Study groups and challenges. A signed-in student gets real groups (create, join by code, share notes, weekly leaderboard) and
// challenge-a-friend; a guest gets the seeded demo circle (GET /api/demo/circle), which never touches a real account.
import { useCallback, useEffect, useRef, useState } from 'react';
import { backend, notes, notifier, showView, requestSignIn } from '../core.js';
import { useSelector, useT } from '../hooks.js';
import { selectDashboard, selectToday } from '../../js/state/selectors.js';
import { detailText } from '../../js/lib/leaderboard-row.js';
import { youName } from '../../js/lib/weakest.js';
import { masteryHistory } from '../../js/lib/mastery-history.js';
import { isSignedIn } from '../../js/lib/session.js';
import { minutesText } from '../../js/lib/study-format.js';

function Row({ row, points }) {
  return (
    <li className={`lb-row${row.you ? ' is-you' : ''}`}>
      <span className="lb-rank">{row.rank}</span>
      <span className="lb-av" aria-hidden="true">{(row.name || '?').slice(0, 1).toUpperCase()}</span>
      <span className="lb-who"><span className="lb-name">{row.you ? youName(row.name) : row.name}</span><span className="lb-sep" aria-hidden="true">·</span><span className="hint">{detailText(row)}</span></span>
      <strong>{points}</strong>
    </li>
  );
}

/** Runs a server task with a busy flag and the error shown in place. */
function useTask() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const run = async (task) => {
    setBusy(true); setMessage('');
    try { await task(); } catch (error) { setMessage(error.message); }
    setBusy(false);
  };
  return { busy, message, setMessage, run };
}

const copy = async (text) => { try { await navigator.clipboard.writeText(text); notifier.success('Code copied.'); } catch { notifier.success(`The code is ${text}`); } };
const Alert = ({ text }) => <p className="auth-error" role="alert" hidden={!text}>{text}</p>;

/** Who studied how long this week: only members who turned sharing on. */
function GroupHours({ group, run, setCurrent }) {
  const { t, language } = useT();
  const sharing = group.leaderboard.filter((r) => r.week_minutes !== undefined).sort((a, b) => b.week_minutes - a.week_minutes);
  return (
    <>
      <h4>{t('group.hoursTitle')}</h4>
      <label className="group-share">
        <input type="checkbox" checked={Boolean(group.share_hours)} onChange={(e) => run(async () => setCurrent(await backend.shareHours(group.id, e.target.checked)))} />
        <span>{t('group.share')}</span>
      </label>
      <p className="hint">{t('group.shareHint')}</p>
      {sharing.length ? (
        <ul className="list">{sharing.map((r) => (
          <li className="shared-note" key={r.rank}>
            <span><strong>{r.you ? youName(r.name) : r.name}</strong>{r.studying && <span className="meta-chip">{t('group.studying')}</span>}</span>
            <span className="tnum">{minutesText(r.week_minutes, language)}</span>
          </li>
        ))}</ul>
      ) : <p className="empty">{t('group.noHours')}</p>}
    </>
  );
}

function GroupDetail({ group, documents, run, setCurrent, reloadList }) {
  const [doc, setDoc] = useState('');
  const open = async () => setCurrent(await backend.group(group.id));
  return (
    <div className="group-detail">
      <div className="group-code-row"><span className="hint">Invite friends with this code</span><strong className="group-code">{group.code}</strong><button className="btn btn-quiet btn-sm" type="button" onClick={() => copy(group.code)}>Copy</button></div>
      <h4>This week</h4>
      <ol className="leaderboard">{group.leaderboard.map((r) => <Row key={r.rank} row={r} points={`${r.points} pts`} />)}</ol>
      <p className="hint">{`Points this week: ${group.points.correct} for a right answer, ${group.points.answer} for any answer, ${group.points.card} per flashcard, ${group.points.session} per voice session.`}</p>
      <GroupHours group={group} run={run} setCurrent={setCurrent} />
      <h4>Shared notes</h4>
      {group.notes.length ? (
        <ul className="list">
          {group.notes.map((n) => (
            <li className="shared-note" key={n.document_id}>
              <span><strong>{n.file_name}</strong><span className="hint">{` ${n.topics} topics, from ${n.mine ? 'you' : n.shared_by}`}</span></span>
              {!n.mine && !n.added && <button className="btn btn-secondary btn-sm" type="button" onClick={() => run(async () => { await backend.addSharedNotes(group.id, n.document_id); await open(); notifier.success(`${n.file_name} was added to your notes.`); notes.refresh(); })}>Add to my notes</button>}
              {!n.mine && n.added && <span className="meta-chip">In your notes</span>}
              {(n.mine || group.owner) && <button className="btn btn-danger-quiet btn-sm" type="button" onClick={() => run(async () => setCurrent(await backend.unshareNotes(group.id, n.document_id)))}>Stop sharing</button>}
            </li>
          ))}
        </ul>
      ) : <p className="empty">Nothing shared yet.</p>}
      {documents.length ? (
        <form className="link-form" onSubmit={(e) => { e.preventDefault(); run(async () => { setCurrent(await backend.shareNotes(group.id, Number(doc || documents[0].id))); notifier.success('Notes shared with the group.'); }); }}>
          <label className="visually-hidden" htmlFor="share-doc">Notes to share</label>
          <select id="share-doc" className="select" value={doc || documents[0].id} onChange={(e) => setDoc(e.target.value)}>{documents.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          <button className="btn btn-secondary" type="submit">Share with the group</button>
        </form>
      ) : <p className="hint">Upload notes to share them with the group.</p>}
      <button className="btn btn-danger-quiet btn-sm" type="button" onClick={() => { if (confirm(`Leave ${group.name}? Notes you shared there stop being shared.`)) run(async () => { await backend.leaveGroup(group.id); setCurrent(null); await reloadList(); }); }}>Leave this group</button>
    </div>
  );
}

function RealGroups({ documents }) {
  const [list, setList] = useState([]);
  const [current, setCurrent] = useState(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const { busy, message, setMessage, run } = useTask();
  const reloadList = useCallback(async () => setList((await backend.groups()).groups), []);
  useEffect(() => { reloadList().catch((e) => setMessage(e.message)); }, [reloadList]);
  return (
    <div id="groupsRoot" className="groups">
      <p className="hint">Make a group, send friends the code, then share notes and compete on a weekly leaderboard.</p>
      {list.length > 0 && <div className="group-tabs" role="group" aria-label="Your groups">{list.map((g) => <button key={g.id} className={`chip-action${current?.id === g.id ? ' is-on' : ''}`} type="button" aria-pressed={current?.id === g.id} onClick={() => run(async () => setCurrent(await backend.group(g.id)))}>{`${g.name} (${g.members})`}</button>)}</div>}
      <Alert text={message} />
      {current && <GroupDetail group={current} documents={documents} run={run} setCurrent={setCurrent} reloadList={reloadList} />}
      <div className="group-forms">
        <form className="link-form" onSubmit={(e) => { e.preventDefault(); run(async () => { setCurrent(await backend.createGroup(name)); setName(''); await reloadList(); }); }}>
          <label className="visually-hidden" htmlFor="group-name">New group name</label>
          <input id="group-name" className="field" type="text" maxLength="60" required placeholder="Group name, e.g. Exam squad" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn btn-primary" type="submit" disabled={busy}>Create</button>
        </form>
        <form className="link-form" onSubmit={(e) => { e.preventDefault(); run(async () => { setCurrent(await backend.joinGroup(code)); setCode(''); await reloadList(); }); }}>
          <label className="visually-hidden" htmlFor="group-code">Group code</label>
          <input id="group-code" className="field code-field" type="text" maxLength="12" required autoComplete="off" placeholder="Code from a friend" value={code} onChange={(e) => setCode(e.target.value)} />
          <button className="btn btn-secondary" type="submit" disabled={busy}>Join</button>
        </form>
      </div>
    </div>
  );
}

function Challenge({ topics }) {
  const [page, setPage] = useState(null);   // an opened challenge: questions to play, or standings
  const [mine, setMine] = useState([]);
  const [answers, setAnswers] = useState({});
  const [pick, setPick] = useState('');
  const [code, setCode] = useState('');
  const started = useRef(0);
  const { busy, message, run } = useTask();
  const reload = async () => setMine((await backend.challenges()).challenges);
  useEffect(() => { reload().catch(() => { /* the forms still work */ }); }, []);
  const show = async (value) => {
    const opened = await backend.openChallenge(value);
    if (opened.played) setPage({ ...(await backend.challengeResult(value)), code: opened.code });
    else { setPage(opened); setAnswers({}); started.current = Date.now(); }
  };
  const playing = page && !page.played && page.questions;
  const topic = pick || topics[0]?.topic_id;
  return (
    <div id="challenge" className="challenge">
      <Alert text={message} />
      {page && <button className="link-btn" type="button" onClick={() => setPage(null)}>Back to challenges</button>}
      {playing && (
        <>
          <p className="hint">{`${page.topic}: ${page.total} questions, one try. ${Object.keys(answers).length} answered.`}</p>
          <form className="challenge-play" onSubmit={(e) => { e.preventDefault(); run(async () => { setPage(await backend.playChallenge(page.code, answers, Math.round((Date.now() - started.current) / 1000))); await reload(); }); }}>
            {page.questions.map((q) => (
              <fieldset className="challenge-q" key={q.position}>
                <legend>{`${q.position}. ${q.question}`}</legend>
                {q.options.map((text) => { const letter = text.trim()[0]; return <label className="choice" key={letter}><input type="radio" name={`q${q.position}`} value={letter} checked={answers[q.position] === letter} onChange={() => setAnswers({ ...answers, [q.position]: letter })} />{` ${text}`}</label>; })}
              </fieldset>
            ))}
            <button className="btn btn-primary btn-lg" type="submit" disabled={busy}>Submit my answers</button>
          </form>
        </>
      )}
      {page && !playing && (
        <>
          <div className="group-code-row"><span className="hint">{`${page.topic}. Send this code to a friend`}</span><strong className="group-code">{page.code}</strong><button className="btn btn-quiet btn-sm" type="button" onClick={() => copy(page.code)}>Copy</button></div>
          {page.played
            ? <ol className="leaderboard">{page.standings.map((r) => <li key={r.rank} className={r.you ? 'is-you' : ''}><span className="lb-rank">{r.rank}</span><span className="lb-name">{r.you ? youName(r.name) : r.name}</span><span className="hint">{`${r.seconds}s`}</span><strong>{`${r.correct}/${r.total}`}</strong></li>)}</ol>
            : <div><p>Play your own challenge to see how friends do.</p><button className="btn btn-primary" type="button" onClick={() => run(() => show(page.code))}>Play it now</button></div>}
          {page.review && <details className="doubt"><summary>See the answers</summary>{page.review.map((r) => <p className="hint" key={r.position}>{`${r.position}. ${r.question} Correct: ${r.correct}`}</p>)}</details>}
        </>
      )}
      {!page && (
        <>
          <p className="hint">Five questions on one topic. Send the code, and the best score wins.</p>
          {topics.length ? (
            <form className="link-form" onSubmit={(e) => { e.preventDefault(); run(async () => { setPage(await backend.createChallenge(Number(topic))); await reload(); }); }}>
              <label className="visually-hidden" htmlFor="challenge-topic">Topic for the challenge</label>
              <select id="challenge-topic" className="select" value={topic} onChange={(e) => setPick(e.target.value)}>{topics.map((tp) => <option key={tp.topic_id} value={tp.topic_id}>{tp.topic_name}</option>)}</select>
              <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Preparing…' : 'Challenge a friend'}</button>
            </form>
          ) : <p className="hint">Add notes to create a challenge, or enter a friend's code.</p>}
          <form className="link-form" onSubmit={(e) => { e.preventDefault(); run(() => show(code)); }}>
            <label className="visually-hidden" htmlFor="challenge-code">Challenge code</label>
            <input id="challenge-code" className="field code-field" type="text" maxLength="12" required autoComplete="off" placeholder="Friend's code" value={code} onChange={(e) => setCode(e.target.value)} />
            <button className="btn btn-secondary" type="submit" disabled={busy}>Play a friend's challenge</button>
          </form>
          {mine.length > 0 && <ul className="list">{mine.map((c) => <li className="shared-note" key={c.code}><span><strong>{c.topic}</strong><span className="hint">{` ${c.players} played`}</span></span><button className="btn btn-quiet btn-sm" type="button" onClick={() => run(() => show(c.code))}>{`Open ${c.code}`}</button></li>)}</ul>}
        </>
      )}
    </div>
  );
}

/** The five-question round against a seeded friend's score. */
export default function Groups() {
  const { t } = useT();
  const dashboard = useSelector(selectDashboard);
  const mastery = dashboard?.mastery ?? [];
  const documents = [...new Map(mastery.map((m) => [m.document_id, m.document]))].map(([id, name]) => ({ id, name }));
  const signedIn = isSignedIn();
  return (
    <section id="panel-groups" className="panel" role="tabpanel" aria-labelledby="tab-groups">
      <div><p className="mono">{t('pg.together')}</p><h1 className="page-title"><span>{t('pg.circleTitle')}</span><em>{t('punct.stop')}</em></h1><p className="lead">{t('pg.togetherText')}</p></div>
      {signedIn ? <RealGroups documents={documents} /> : <div className="empty-state"><p>Sign in to create a study group or join a friend's with a code.</p><button className="btn btn-primary" type="button" onClick={requestSignIn}>Sign in or create an account</button></div>}
      {signedIn && <section className="block" aria-labelledby="h-challenge"><h3 id="h-challenge">{t('pg.challenge')}</h3><Challenge topics={mastery} /></section>}
    </section>
  );
}
