'use client';

import type { PauseReason } from '@truthboard/core';
import { useMutation } from 'convex/react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../../../../convex/_generated/api';
import {
  AUDITOR_MAX, AUDIT_RULES, PAUSED_TURN_ON, RATING_NOTE_MAX, TURN_ON_RULES, onSummary, pauseText, ratingsErrorCode, ratingsErrorMessage, stateName, stateStatus,
} from '../../lib/operator/ratings-copy';
import { OperatorHeader } from './operator-header';

type StateRow = { state: string; ratingsOn: boolean; changedBy: string | null; updatedAt: number | null };
type Pause = { paused: boolean; pauseReason: PauseReason | null; pausedSince: number | null; auditedOn: number | null; auditRecordedAt: number | null; auditRecordedBy: string | null };

const when = (at: number) => new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const today = () => new Date().toISOString().slice(0, 10);

/** Pending, error and success lines for one form. */
function useFeedback() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function run(action: () => Promise<unknown>, success: string): Promise<boolean> {
    setBusy(true); setError(''); setNotice('');
    try { await action(); setNotice(success); return true; }
    catch (cause) { setError(ratingsErrorMessage(cause)); return false; }
    finally { setBusy(false); }
  }
  const lines = (id: string) => <><div id={id} className="operator-error" role="alert">{error}</div><p className="operator-saved" role="status">{notice}</p></>;
  return { busy, run, lines };
}

/**
 * Operator → AI ratings by state (prototype judgment.js `aiStatesPage`): which states have AI ratings on, the audit
 * pause and recording a new bias audit. Every read and change is audited on the server, which decides every rule; this
 * page only shows the server's answers.
 */
export function AiRatings() {
  const readStates = useMutation(api.ratings.settings.readStates);
  const readPause = useMutation(api.ratings.settings.readPause);
  const [states, setStates] = useState<StateRow[] | null>(null);
  const [pause, setPause] = useState<Pause | null>(null);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    try {
      const [list, current] = await Promise.all([readStates({}), readPause({})]);
      setStates(list as unknown as StateRow[]); setPause(current as unknown as Pause); setLoadError('');
    } catch (cause) { setStates(null); setPause(null); setLoadError(ratingsErrorCode(cause)); }
  }, [readStates, readPause]);
  // Each read is audited: load once, and again only after a change. The ref keeps StrictMode's double mount from
  // auditing a second read.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void load();
  }, [load]);

  const onStates = states?.filter((s) => s.ratingsOn).map((s) => s.state) ?? [];
  return <main className="operator-page">
    <OperatorHeader current="ai-ratings" />
    <div className="operator-content">
      <div className="operator-title-row"><div><p className="operator-eyebrow">AI RATINGS</p><h1>AI ratings by state</h1>{states && pause && <p className="operator-subtitle" id="ais-summary">{onSummary(onStates, pause.paused)}</p>}</div><span className="audit-note">Every read and change is audited</span></div>
      {loadError ? <section className="operator-sheet"><h2>{loadError === 'forbidden' ? 'Operator access required' : 'AI ratings could not be loaded'}</h2><p className="muted-copy">{loadError === 'forbidden' ? 'Sign in with an operator account to change AI ratings.' : 'Refresh the page to try again.'}</p></section>
        : states && pause ? <div className="operator-stack">
          <AuditSection pause={pause} onSaved={load} />
          <StatesSection states={states} paused={pause.paused} onSaved={load} />
          <TurnOnForm states={states} paused={pause.paused} onSaved={load} />
        </div> : <p role="status">Loading…</p>}
    </div>
  </main>;
}

/** The audit pause and, while it is in force, the only way to lift it: recording a new bias audit. */
function AuditSection({ pause, onSaved }: { pause: Pause; onSaved: () => Promise<void> }) {
  const record = useMutation(api.ratings.settings.recordAudit);
  const [auditor, setAuditor] = useState('');
  const [auditedOn, setAuditedOn] = useState('');
  const { busy, run, lines } = useFeedback();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(() => record({ auditor, auditedOn }), 'New bias audit recorded. AI ratings resume where the states list has them on.').then((ok) => {
      if (ok) { setAuditor(''); setAuditedOn(''); void onSaved(); }
    });
  };
  return <section className="operator-sheet" id="ais-audit" aria-labelledby="ais-audit-heading">
    <h2 id="ais-audit-heading">Bias audit</h2>
    <p><span className={`operator-status ${pause.paused ? 'status-needsinfo' : 'status-approved'}`}>{pause.paused ? 'Paused' : 'Not paused'}</span> {pauseText(pause)}</p>
    {pause.auditRecordedAt !== null && <p className="muted-copy">Last audit recorded {when(pause.auditRecordedAt)}.</p>}
    {pause.paused && <form onSubmit={submit} aria-label="Record a new bias audit">
      <label className="operator-field">Who carried out the audit<input name="auditor" value={auditor} maxLength={AUDITOR_MAX} onChange={(e) => setAuditor(e.target.value)} /></label>
      <label className="operator-field">Audit date<input name="auditedOn" type="date" value={auditedOn} max={today()} onChange={(e) => setAuditedOn(e.target.value)} /></label>
      <p className="muted-copy">{AUDIT_RULES}</p>
      {lines('ais-audit-error')}
      <div className="operator-row-end"><button className="operator-button primary" type="submit" disabled={busy}>Record audit</button></div>
    </form>}
  </section>;
}

function StateTable({ rows, paused, caption, onSaved }: { rows: StateRow[]; paused: boolean; caption: string; onSaved: () => Promise<void> }) {
  return <div className="ais-wrap"><table className="ais-table">
    <caption className="sr-only">{caption}</caption>
    <thead><tr><th scope="col">State</th><th scope="col">AI ratings</th><th scope="col">Last changed</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
    <tbody>{rows.map((row) => <StateRowView key={row.state} row={row} paused={paused} onSaved={onSaved} />)}</tbody>
  </table></div>;
}

function StateRowView({ row, paused, onSaved }: { row: StateRow; paused: boolean; onSaved: () => Promise<void> }) {
  const setState = useMutation(api.ratings.settings.setState);
  const { busy, run, lines } = useFeedback();
  const turnOff = () => void run(() => setState({ state: row.state, on: false }), `AI ratings turned off in ${stateName(row.state)}. Logged.`).then((ok) => { if (ok) void onSaved(); });
  return <tr data-state={row.state}>
    <th scope="row">{stateName(row.state)}</th>
    <td><span className={`operator-status${row.ratingsOn ? (paused ? ' status-needsinfo' : ' status-approved') : ''}`}>{stateStatus(row.ratingsOn, paused)}</span></td>
    <td>{row.updatedAt !== null ? when(row.updatedAt) : '—'}</td>
    <td>{row.ratingsOn && <button className="operator-button small" type="button" disabled={busy} onClick={turnOff} aria-label={`Turn off AI ratings in ${stateName(row.state)}`}>Turn off</button>}{lines(`ais-off-${row.state}`)}</td>
  </tr>;
}

function StatesSection({ states, paused, onSaved }: { states: StateRow[]; paused: boolean; onSaved: () => Promise<void> }) {
  const byName = [...states].sort((a, b) => stateName(a.state).localeCompare(stateName(b.state)));
  const on = byName.filter((s) => s.ratingsOn);
  const rest = byName.filter((s) => !s.ratingsOn);
  return <section className="operator-sheet" aria-labelledby="ais-states-heading">
    <h2 id="ais-states-heading">States</h2>
    {on.length > 0 ? <StateTable rows={on} paused={paused} caption="States with AI ratings on" onSaved={onSaved} /> : <p className="muted-copy">No state has AI ratings on.</p>}
    <details className="ais-more"><summary>All other states ({rest.length})</summary><StateTable rows={rest} paused={paused} caption="All other states" onSaved={onSaved} /></details>
  </section>;
}

function TurnOnForm({ states, paused, onSaved }: { states: StateRow[]; paused: boolean; onSaved: () => Promise<void> }) {
  const setState = useMutation(api.ratings.settings.setState);
  const off = [...states].filter((s) => !s.ratingsOn).sort((a, b) => stateName(a.state).localeCompare(stateName(b.state)));
  const [state, setChoice] = useState('');
  const [note, setNote] = useState('');
  const { busy, run, lines } = useFeedback();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(() => setState({ state, on: true, note }), `AI ratings turned on in ${stateName(state)}. Logged.`).then((ok) => {
      if (ok) { setChoice(''); setNote(''); void onSaved(); }
    });
  };
  return <form className="operator-sheet" id="ais-form" aria-labelledby="ais-form-heading" onSubmit={submit}>
    <h2 id="ais-form-heading">Turn on AI ratings in a state</h2>
    {paused && <p className="muted-copy" id="ais-paused">{PAUSED_TURN_ON}</p>}
    <label className="operator-field">State<select name="state" value={state} disabled={paused} onChange={(e) => setChoice(e.target.value)}>
      <option value="">Choose a state</option>
      {off.map((s) => <option key={s.state} value={s.state}>{stateName(s.state)}</option>)}
    </select></label>
    <label className="operator-field">Note<textarea name="note" rows={2} maxLength={RATING_NOTE_MAX} value={note} disabled={paused} placeholder="Who signed off for this state, and the memo reference" onChange={(e) => setNote(e.target.value)} /></label>
    <ul className="ais-rules">{TURN_ON_RULES.map((rule) => <li key={rule}>{rule}</li>)}</ul>
    {lines('ais-error')}
    <div className="operator-row-end"><button className="operator-button primary" type="submit" disabled={busy || paused}>Turn on</button></div>
  </form>;
}
