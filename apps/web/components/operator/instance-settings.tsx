'use client';

import { useMutation, useQuery } from 'convex/react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../../../../convex/_generated/api';
import type { Id } from '../../../../convex/_generated/dataModel';
import {
  MAINTENANCE_COPY, MODE_COPY, NEW_INCIDENT_STATES, UNVERIFIED_COPY, PART_LABEL, STATE_LABEL, STATUS_PARTS, SUBPROCESSOR_SENDING_OFF, instanceErrorCode, instanceErrorMessage, modeLabel, singleBlockedText, whoText,
  type InstanceMode, type SingleModeBlock,
} from '../../lib/operator/instance-copy';
import { POLICY_COPY, POLICY_PAGE_COPY, currentLine, policyErrorMessage, type PolicyKind } from '../../lib/policy/policy-copy';
import { OperatorHeader } from './operator-header';

type Settings = { mode: InstanceMode; blocked: SingleModeBlock | null; companyCount: number; companyId: string | null; updatedAt: number | null; maintenance: 'on' | 'off' };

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
  // Each read is audited: load once, and again only after a change. The ref keeps React's development double-mount
  // (StrictMode) from auditing a second read.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void load();
  }, [load]);

  return <main className="operator-page">
    <OperatorHeader current="instance" />
    <div className="operator-content">
      <div className="operator-title-row"><div><p className="operator-eyebrow">INSTANCE</p><h1>Instance</h1><p className="operator-subtitle">How this copy of Truthboard is set up.</p></div><span className="audit-note">Every read and change is audited</span></div>
      {loadError ? <section className="operator-sheet"><h2>{loadError === 'forbidden' ? 'Operator access required' : 'Instance settings could not be loaded'}</h2><p className="muted-copy">{loadError === 'forbidden' ? 'Sign in with an operator account to change instance settings.' : 'Refresh the page to try again.'}</p></section>
        : settings && instance ? <div className="operator-stack">
          <ModeForm settings={settings} runFor={instance.runFor} onSaved={load} />
          {settings.mode === 'single' && !instance.runFor && <UnverifiedCompanies onRejected={load} />}
          <NameForm current={instance.instanceName} onSaved={load} />
          <MaintenanceForm on={settings.maintenance === 'on'} onSaved={load} />
          <Incidents />
          <SubprocessorNotices />
          <Policies />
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
    <p className="muted-copy inst-who">{whoText(settings.mode, runFor, settings.companyCount)}{settings.mode === 'multiple' && <> <a className="operator-link" href="/operator/companies">Open company review</a></>}</p>
    {singleOff && <p className="muted-copy" id="inst-single-why">{singleBlockedText(settings.blocked!, settings.companyCount)}</p>}
    {lines('inst-error')}
    <div className="operator-row-end"><button className="operator-button primary" type="submit" disabled={busy || choice === settings.mode}>Save</button></div>
  </form>;
}

/**
 * (WS1) Maintenance: while it is on, every candidate and employer page shows Maintenance from the server-side gate. This
 * workspace and the public pages, including the status page, stay open so it can be ended here.
 */
function MaintenanceForm({ on, onSaved }: { on: boolean; onSaved: () => Promise<void> }) {
  const setMaintenance = useMutation(api.instance.settings.setMaintenance);
  const { busy, run, lines } = useFeedback();
  const toggle = () => void run(() => setMaintenance({ on: !on }), on ? 'Maintenance ended.' : 'Maintenance started.').then((ok) => { if (ok) void onSaved(); });
  return <section className="operator-sheet" aria-labelledby="inst-maint-heading">
    <h2 id="inst-maint-heading">Maintenance</h2>
    <p className="muted-copy">{MAINTENANCE_COPY[on ? 'on' : 'off']}</p>
    {lines('inst-maint-error')}
    <div className="operator-row-end"><button className={`operator-button${on ? ' primary' : ''}`} type="button" disabled={busy} onClick={toggle}>{on ? 'End maintenance' : 'Start maintenance'}</button></div>
  </section>;
}

type Waiting = { id: Id<'companies'>; name: string; website: string };

/**
 * A single-company instance's squatter: any company set up here holds setup, verified or not, so the operator may
 * reject one whose domain isn't verified (the only review the server allows here), with a message to it.
 */
function UnverifiedCompanies({ onRejected }: { onRejected: () => Promise<void> }) {
  const readQueue = useMutation(api.authz.operatorCompanies.queue);
  const review = useMutation(api.authz.operatorCompanies.review);
  const [waiting, setWaiting] = useState<Waiting[] | null>(null);
  const [form, setForm] = useState<Record<string, { reason: string; message: string }>>({});
  const { busy, run, lines } = useFeedback();
  const load = useCallback(async () => {
    try {
      const rows = await readQueue({});
      setWaiting(rows.filter((row) => !row.domainVerified && (row.status === 'unreviewed' || row.status === 'needs-info')).map(({ id, name, website }) => ({ id, name, website })));
    } catch { setWaiting([]); }
  }, [readQueue]);
  // The queue read is audited: once, and again after a rejection (the same StrictMode guard as the settings read).
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void load();
  }, [load]);
  const field = (id: Id<'companies'>) => form[id] ?? { reason: '', message: '' };
  const reject = (id: Id<'companies'>) => void run(() => review({ companyId: id, outcome: 'rejected', reason: field(id).reason, message: field(id).message }), UNVERIFIED_COPY.rejected)
    .then((ok) => { if (ok) { void load(); void onRejected(); } });
  return <section className="operator-sheet" aria-labelledby="inst-waiting-heading">
    <h2 id="inst-waiting-heading">{UNVERIFIED_COPY.heading}</h2>
    <p className="muted-copy">{UNVERIFIED_COPY.intro}</p>
    {waiting === null ? <p role="status">Loading…</p> : waiting.length === 0 ? <p className="muted-copy">{UNVERIFIED_COPY.none}</p>
      : <ul className="operator-list">{waiting.map((c) => <li key={c.id} className="inst-waiting">
        <div><strong>{c.name}</strong><span>{c.website}</span></div>
        <label className="operator-field"><span>{UNVERIFIED_COPY.reason}</span><input name="reason" maxLength={120} value={field(c.id).reason} onChange={(e) => setForm({ ...form, [c.id]: { ...field(c.id), reason: e.target.value } })} /></label>
        <label className="operator-field"><span>{UNVERIFIED_COPY.message}</span><textarea name="message" rows={2} maxLength={600} value={field(c.id).message} onChange={(e) => setForm({ ...form, [c.id]: { ...field(c.id), message: e.target.value } })} /></label>
        <p className="operator-warning" id={`inst-reject-warning-${c.id}`} role="note">{UNVERIFIED_COPY.warning}</p>
        <div className="operator-row-end"><button type="button" className="operator-button danger" aria-describedby={`inst-reject-warning-${c.id}`} disabled={busy || !field(c.id).reason.trim() || !field(c.id).message.trim()} onClick={() => reject(c.id)}>Reject {c.name}</button></div>
      </li>)}</ul>}
    {lines('inst-waiting-error')}
  </section>;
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

/**
 * (RC1) Policies (prototype claims.js `policiesSection`): publish a new version of the privacy notice and candidate
 * terms, or of the employer terms. It applies at once: people who accepted an older one are asked again before they
 * continue, and candidates who haven't accepted it are hidden from employers. The server checks and audits it.
 */
function Policies() {
  const current = useQuery(api.policy.policies.current, {});
  const publish = useMutation(api.policy.policies.publish);
  const [form, setForm] = useState<{ kind: PolicyKind; version: string; effective: string; summary: string }>({ kind: 'candidate', version: '', effective: '', summary: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      await publish(form);
      setNotice(POLICY_PAGE_COPY.published);
      setForm((f) => ({ ...f, version: '', effective: '', summary: '' }));
    } catch (cause) { setError(policyErrorMessage(cause, current?.[form.kind]?.version ?? null)); }
    finally { setBusy(false); }
  };
  return <form className="operator-sheet" aria-labelledby="pol-heading" onSubmit={(e) => void submit(e)}>
    <h2 id="pol-heading">Policies</h2>
    <p className="muted-copy">{POLICY_PAGE_COPY.publishIntro}</p>
    {current && <ul className="operator-list">{(Object.keys(POLICY_COPY) as PolicyKind[]).map((kind) => <li key={kind}>
      <div><strong>{POLICY_COPY[kind][0]}</strong><span>{currentLine(kind, current[kind])}</span>{current[kind] && <span>{current[kind]!.summary}</span>}</div>
      {current[kind] && <span className="operator-status status-approved">v{current[kind]!.version}</span>}
    </li>)}</ul>}
    <div className="operator-form-grid">
      <label className="operator-field"><span>Policy</span><select name="policy" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as PolicyKind })}>{(Object.keys(POLICY_COPY) as PolicyKind[]).map((kind) => <option key={kind} value={kind}>{POLICY_COPY[kind][0]}</option>)}</select></label>
      <label className="operator-field"><span>Version</span><input name="version" maxLength={14} placeholder="1.1" required value={form.version} onChange={(e) => setForm({ ...form, version: e.target.value })} /></label>
      <label className="operator-field"><span>Effective</span><input name="effective" type="date" required value={form.effective} onChange={(e) => setForm({ ...form, effective: e.target.value })} /></label>
    </div>
    <label className="operator-field"><span>What changed</span><textarea name="summary" rows={2} maxLength={400} required value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} /><small>{POLICY_PAGE_COPY.publishHint}</small></label>
    <div id="pol-error" className="operator-error" role="alert">{error}</div><p className="operator-saved" role="status">{notice}</p>
    <div className="operator-row-end"><button className="operator-button primary" type="submit" disabled={busy}>Publish version</button></div>
  </form>;
}
