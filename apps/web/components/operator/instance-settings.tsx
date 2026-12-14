'use client';

import { useMutation, useQuery } from 'convex/react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../../../../convex/_generated/api';
import {
  MODE_COPY, NEW_INCIDENT_STATES, PART_LABEL, STATE_LABEL, STATUS_PARTS, SUBPROCESSOR_SENDING_OFF, instanceErrorCode, instanceErrorMessage, modeLabel, singleBlockedText, whoText,
  type InstanceMode, type SingleModeBlock,
} from '../../lib/operator/instance-copy';
import { OperatorHeader } from './operator-header';

type Settings = { mode: InstanceMode; blocked: SingleModeBlock | null; companyCount: number; companyId: string | null; updatedAt: number | null };

const when = (at: number) => new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Pending, error and success lines for one form. */
function useFeedback() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function run(action: () => Promise<unknown>, success: string): Promise<boolean> {
    setBusy(true); setError(''); setNotice('');
    try { await action(); setNotice(success); return true; }
    catch (cause) { setError(instanceErrorMessage(cause)); return false; }
    finally { setBusy(false); }
  }
  const lines = (id: string) => <><div id={id} className="operator-error" role="alert">{error}</div><p className="operator-saved" role="status">{notice}</p></>;
  return { busy, run, lines };
}

/**
 * Operator → Instance (prototype instance.js and fulfil.js `opsSections`): who hires on this Truthboard, its name,
 * incidents for the public status page, and subprocessor notices. Every read and change is audited on the server,
 * which decides every rule; this page only shows the server's answers.
 */
export function InstanceSettings() {
  const read = useMutation(api.instance.settings.read);
  const instance = useQuery(api.instance.settings.instance, {});
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    try { setSettings((await read({})) as Settings | null); setLoadError(''); }
    catch (cause) { setSettings(null); setLoadError(instanceErrorCode(cause)); }
  }, [read]);
  // Each read is audited: load once, and again only after a change.
  useEffect(() => { void load(); }, [load]);

  return <main className="operator-page">
    <OperatorHeader current="instance" />
    <div className="operator-content">
      <div className="operator-title-row"><div><p className="operator-eyebrow">INSTANCE</p><h1>Instance</h1><p className="operator-subtitle">How this copy of Truthboard is set up.</p></div><span className="audit-note">Every read and change is audited</span></div>
      {loadError ? <section className="operator-sheet"><h2>{loadError === 'forbidden' ? 'Operator access required' : 'Instance settings could not be loaded'}</h2><p className="muted-copy">{loadError === 'forbidden' ? 'Sign in with an operator account to change instance settings.' : 'Refresh the page to try again.'}</p></section>
        : settings && instance ? <div className="operator-stack">
          <ModeForm settings={settings} runFor={instance.runFor} onSaved={load} />
          <NameForm current={instance.instanceName} onSaved={load} />
          <Incidents />
          <SubprocessorNotices />
        </div> : <p role="status">Loading…</p>}
    </div>
  </main>;
}

function ModeForm({ settings, runFor, onSaved }: { settings: Settings; runFor: { name: string; domain: string | null } | null; onSaved: () => Promise<void> }) {
  const setMode = useMutation(api.instance.settings.setMode);
  const [choice, setChoice] = useState<InstanceMode>(settings.mode);
  const { busy, run, lines } = useFeedback();
  useEffect(() => setChoice(settings.mode), [settings.mode]);
  const singleOff = settings.mode === 'multiple' && settings.blocked !== null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(() => setMode({ mode: choice }), `Saved: ${MODE_COPY[choice][0].toLowerCase()}.`).then((ok) => { if (ok) void onSaved(); });
  };
  return <form className="operator-sheet" aria-labelledby="inst-mode-heading" onSubmit={submit}>
    <h2 id="inst-mode-heading">Companies on this instance</h2>
    {settings.updatedAt === null && <p className="muted-copy">No choice saved yet: this instance works as multiple companies, with each company reviewed, until you choose.</p>}
    <div className="operator-choices" role="radiogroup" aria-label="Companies on this instance">
      {(['single', 'multiple'] as const).map((mode) => {
        const off = mode === 'single' && singleOff;
        return <label key={mode} className={`operator-choice${off ? ' is-disabled' : ''}`}>
          <input type="radio" name="mode" value={mode} checked={choice === mode} disabled={off} aria-describedby={off ? 'inst-single-why' : undefined} onChange={() => setChoice(mode)} />
          <span><strong>{modeLabel(mode)}</strong><small>{MODE_COPY[mode][1]}</small></span>
        </label>;
      })}
    </div>
    <p className="muted-copy inst-who">{whoText(settings.mode, runFor, settings.companyCount)}{settings.mode === 'multiple' && <> <a className="operator-link" href="/operator">Open company review</a></>}</p>
    {singleOff && <p className="muted-copy" id="inst-single-why">{singleBlockedText(settings.blocked!, settings.companyCount)}</p>}
    {lines('inst-error')}
    <div className="operator-row-end"><button className="operator-button primary" type="submit" disabled={busy || choice === settings.mode}>Save</button></div>
  </form>;
}

function NameForm({ current, onSaved }: { current: string | null; onSaved: () => Promise<void> }) {
  const setName = useMutation(api.instance.settings.setName);
  const [name, setNameValue] = useState(current ?? '');
  const { busy, run, lines } = useFeedback();
  useEffect(() => setNameValue(current ?? ''), [current]);
  const save = (value: string | null, message: string) => void run(() => setName({ name: value }), message).then((ok) => { if (ok) void onSaved(); });
  return <form className="operator-sheet" aria-labelledby="inst-name-heading" onSubmit={(e) => { e.preventDefault(); save(name, 'Instance name saved.'); }}>
    <h2 id="inst-name-heading">Instance name</h2>
    <p className="muted-copy">Optional. Without a name, pages say “this Truthboard”.</p>
    <label className="operator-field"><span>Name</span><input name="instance-name" maxLength={60} value={name} onChange={(e) => setNameValue(e.target.value)} /></label>
    {lines('inst-name-error')}
    <div className="operator-row-end">{current && <button className="operator-button" type="button" disabled={busy} onClick={() => save(null, 'Instance name cleared.')}>Clear name</button>}<button className="operator-button primary" type="submit" disabled={busy || !name.trim()}>Save name</button></div>
  </form>;
}

function Incidents() {
  const status = useQuery(api.instance.settings.status, {});
  const post = useMutation(api.instance.settings.postIncident);
  const resolve = useMutation(api.instance.settings.resolveIncident);
  const [form, setForm] = useState({ title: '', part: STATUS_PARTS[0][0] as string, state: NEW_INCIDENT_STATES[0][0] as string, detail: '' });
  const { busy, run, lines } = useFeedback();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(() => post({ title: form.title, part: form.part, state: form.state, ...(form.detail.trim() ? { detail: form.detail } : {}) }), 'Posted to the status page.')
      .then((ok) => { if (ok) setForm((f) => ({ ...f, title: '', detail: '' })); });
  };
  return <form className="operator-sheet" aria-labelledby="inc-heading" onSubmit={submit}>
    <h2 id="inc-heading">Status and incidents</h2>
    <p className="muted-copy">Posted to the public <a className="operator-link" href="/status">status page</a>.</p>
    {status && status.incidents.length > 0 && <ul className="operator-list">{status.incidents.slice(0, 5).map((i) => <li key={i.id}>
      <div><strong>{i.title}</strong><span>{PART_LABEL[i.part] ?? i.part} · {when(i.postedAt)}</span></div>
      <span className={`operator-status ${i.state === 'resolved' ? 'status-approved' : 'status-needsinfo'}`}>{STATE_LABEL[i.state] ?? i.state}</span>
      {i.state !== 'resolved' && <button type="button" className="operator-button small" disabled={busy} onClick={() => void run(() => resolve({ incidentId: i.id }), 'Resolved on the status page.')}>Resolve</button>}
    </li>)}</ul>}
    <div className="operator-form-grid">
      <label className="operator-field"><span>Title</span><input name="title" maxLength={120} required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
      <label className="operator-field"><span>Affected</span><select name="part" value={form.part} onChange={(e) => setForm({ ...form, part: e.target.value })}>{STATUS_PARTS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label className="operator-field"><span>Status</span><select name="state" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })}>{NEW_INCIDENT_STATES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    </div>
    <label className="operator-field"><span>Details <em>(optional)</em></span><textarea name="detail" rows={2} maxLength={600} value={form.detail} onChange={(e) => setForm({ ...form, detail: e.target.value })} /></label>
    {lines('inc-error')}
    <div className="operator-row-end"><button className="operator-button primary" type="submit" disabled={busy}>Post incident</button></div>
  </form>;
}

/**
 * Subprocessor notices with sending off. TODO(NT1): once the notification outbox exists, "Announce change" stores the
 * notice and sends it to subscribers. Until then nothing is stored or sent, and the form says so.
 */
function SubprocessorNotices() {
  return <section className="operator-sheet" aria-labelledby="subproc-heading">
    <h2 id="subproc-heading">Subprocessor notices</h2>
    <p className="muted-copy">{SUBPROCESSOR_SENDING_OFF}</p>
    <label className="operator-field"><span>Announce a change</span><textarea name="summary" rows={2} maxLength={600} disabled placeholder="Who, what for, and when it starts" aria-describedby="subproc-off" /></label>
    <p className="muted-copy" id="subproc-off">Sending is off.</p>
    <div className="operator-row-end"><button className="operator-button primary" type="button" disabled>Announce change</button></div>
  </section>;
}
