'use client';

import { useMutation, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../../../../convex/_generated/api';
import {
  BLOCKER_NOTE, MANAGER_LEAD, QUEUE_LEAD, REQUEST_BADGE, historyText, queueTabs, requestErrorMessage, rowLine, startLabel, whenLabel, type RequestStatus,
} from '../../lib/requests/request-copy';
import { Dialog, RecruiterFrame } from '../recruiter/frame';
import { WorkspaceTopBar } from '../workspace/top-bar';
import './requests.css';

type Home = FunctionReturnType<typeof api.employer.requests.home>;
type Row = Extract<Home, { state: 'author' }>['requests'][number];
type Detail = FunctionReturnType<typeof api.employer.requests.get>;
type Options = FunctionReturnType<typeof api.employer.requests.formOptions>;

/** The hiring manager workspace's links. Q1 opens it with Requests; HM1 adds Home, Shared with you and Compare. */
export const MANAGER_NAV = [{ id: 'mreqs', label: 'Requests', href: '/manager/requests' }] as const;

/** The hiring manager workspace frame: the WS1 top bar, then the page head. */
function ManagerFrame({ actions, children }: { actions?: ReactNode; children: ReactNode }) {
  return <main className="rc-shell">
    <WorkspaceTopBar area="manager" label="Hiring manager" items={MANAGER_NAV} current="mreqs" />
    <div className="rc-content"><div className="rc-head"><div><h1>Requests</h1><p>{MANAGER_LEAD}</p></div>{actions && <div className="rc-row">{actions}</div>}</div>{children}</div>
  </main>;
}

const Badge = ({ status }: { status: RequestStatus }) => <span className={`rc-badge ${REQUEST_BADGE[status][1]}`}>{REQUEST_BADGE[status][0]}</span>;

/**
 * Keeps the selection on a listed request; with none, opens the first on a wide window (prototype `S.rqSel`). A request
 * just created is selected before the list shows it, so only a request that left the list resets the selection.
 */
function useSelection(rows: readonly Row[] | undefined) {
  const [selected, setSelected] = useState<string | null>(null);
  const seen = useRef(new Set<string>());
  useEffect(() => {
    if (!rows) return;
    const listed = rows.some((r) => r.id === selected);
    for (const r of rows) seen.current.add(r.id);
    if (listed || (selected !== null && !seen.current.has(selected))) return;
    if (selected !== null) seen.current.delete(selected);
    setSelected(typeof window !== 'undefined' && window.innerWidth > 720 ? rows[0]?.id ?? null : null);
  }, [rows, selected]);
  return [selected, setSelected] as const;
}

function RequestList({ rows, selected, onOpen, label }: { rows: readonly Row[]; selected: string | null; onOpen: (id: string) => void; label: string }) {
  return <ul className="rc-cand-list" aria-label={label}>{rows.map((r) => <li key={r.id}>
    <button type="button" className="rc-cand" aria-pressed={r.id === selected} onClick={() => onOpen(r.id)}>
      <span className="rc-row between"><strong>{r.title || 'Untitled request'}</strong><Badge status={r.status} /></span>
      <span>{rowLine(r.headcount, r.start)}</span>
      <span className="rc-cand-foot"><span>{r.author} · {whenLabel(r.updatedAt)}</span></span>
    </button>
  </li>)}</ul>;
}

function Empty({ title, text }: { title: string; text: string }) {
  return <div className="rc-empty"><strong>{title}</strong><span>{text}</span></div>;
}

/** The decision note the author should read (prototype `rqLatestNote`): shown while changes are asked or after a decline. */
function LatestNote({ detail }: { detail: Detail }) {
  if (detail.status !== 'changes' && detail.status !== 'declined') return null;
  const h = [...detail.history].reverse().find((x) => x.note && (x.action === 'changes' || x.action === 'declined'));
  if (!h) return null;
  return <p className={`rc-callout${detail.status === 'changes' ? ' warn' : ''}`}><span><strong>{h.actor}:</strong> {h.note}</span></p>;
}

/** The draft job approval created: its title and status only (prototype `rqJobLine`). */
function JobLine({ detail, admin }: { detail: Detail; admin: boolean }) {
  if (!detail.job) return null;
  return <div className="rq-job"><div><strong>{detail.job.title}</strong><span>{detail.job.status} job made from this request</span></div>
    {admin && <a className="rc-btn small" href={`/recruiter/jobs/${detail.job.id}`}>Open job</a>}</div>;
}

function Facts({ detail, options }: { detail: Detail; options: Options | undefined }) {
  const ratings = options?.locations.find((l) => l.code === detail.location);
  const fact = (k: string, v: string) => <div><dt>{k}</dt><dd>{v || <span className="rq-none">Not set</span>}</dd></div>;
  return <dl className="rq-facts">
    {fact('Headcount', detail.headcount === null ? '' : String(detail.headcount))}
    {fact('Target start', startLabel(detail.start))}
    {fact('Location', `${detail.locationLabel}${ratings ? (ratings.ratingsOn ? ' · AI ratings on' : ' · AI ratings off') : ''}`)}
    {fact('Pay range', detail.payLabel)}
  </dl>;
}

function CoreList({ options }: { options: Options | undefined }) {
  return <>{(options?.core ?? []).map((c) => <li key={c.name} className="rq-req"><div><strong>{c.name}</strong><span>{c.evidence}</span></div><span className="rc-badge ok">Core</span></li>)}</>;
}

function History({ detail }: { detail: Detail }) {
  return <ol className="rq-hist">{[...detail.history].reverse().map((h, i) => <li key={`${h.at}-${i}`}>
    <span className="rq-dot" aria-hidden="true" />
    <div><p><strong>{h.actor}</strong> <span>{h.role}</span></p><p>{historyText(h.action, detail.from?.title ?? null)}</p>{h.note && <p className="rq-note">{h.note}</p>}</div>
    <time dateTime={new Date(h.at).toISOString()}>{whenLabel(h.at)}</time>
  </li>)}</ol>;
}

/** A request as read (prototype `rqDetailView`), with the decider's action bar for an Admin who may decide it. */
function RequestView({ detail, options, admin, bar }: { detail: Detail; options: Options | undefined; admin: boolean; bar?: ReactNode }) {
  return <article className="rc-profile">
    <header className="rc-profile-head"><div><h2>{detail.title}</h2><p className="rc-fine">Requested by {detail.author}</p></div><Badge status={detail.status} /></header>
    <LatestNote detail={detail} />
    <JobLine detail={detail} admin={admin} />
    <section className="rq-sec"><h3>Why it’s needed</h3><p className="rq-why">{detail.reason || <span className="rq-none">Not written yet</span>}</p></section>
    <section className="rq-sec"><h3>Role details</h3><Facts detail={detail} options={options} /></section>
    <section className="rq-sec"><h3>Requirements</h3><ul className="rq-reqs"><CoreList options={options} />
      {detail.suggestions.map((s, i) => <li key={i} className="rq-req"><div><strong>{s.name || 'Unnamed'}</strong><span>{s.evidence}</span></div><span className="rc-badge">Suggested</span></li>)}
    </ul></section>
    <section className="rq-sec"><h3>History</h3><History detail={detail} /></section>
    {bar}
  </article>;
}

type Form = { title: string; reason: string; headcount: string; start: string; location: string; city: string; payMin: string; payMax: string; payPeriod: 'year' | 'hour'; suggestions: { name: string; evidence: string }[] };
const SAVE_DELAY = 400;
const toForm = (d: Detail): Form => ({
  title: d.title, reason: d.reason, headcount: d.headcount === null ? '' : String(d.headcount), start: d.start, location: d.location, city: d.city,
  payMin: d.payMin === null ? '' : String(d.payMin), payMax: d.payMax === null ? '' : String(d.payMax), payPeriod: d.payPeriod, suggestions: d.suggestions.map((s) => ({ ...s })),
});
const num = (s: string) => (s.trim() === '' ? null : Number(s));
const toFields = (f: Form) => ({ ...f, headcount: num(f.headcount), payMin: num(f.payMin), payMax: num(f.payMax) });

/** The author's editor (prototype `rqEditor`): changes save as you type; the server's findings say what blocks sending. */
function RequestEditor({ detail, options, onNotice }: { detail: Detail; options: Options | undefined; onNotice: (text: string) => void }) {
  const save = useMutation(api.employer.requests.save);
  const submit = useMutation(api.employer.requests.submit);
  const [form, setForm] = useState<Form>(() => toForm(detail));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const formRef = useRef(form);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const flush = useCallback((): Promise<boolean> => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const run = chain.current.then(async () => {
      try { await save({ requestId: detail.id, fields: toFields(formRef.current) }); setError(''); return true; } catch (cause) { setError(requestErrorMessage(cause)); return false; }
    });
    chain.current = run.catch(() => undefined);
    return run;
  }, [detail.id, save]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  function edit(change: (f: Form) => Form) {
    const next = change(formRef.current);
    formRef.current = next;
    setForm(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), SAVE_DELAY);
  }
  const field = (key: keyof Omit<Form, 'suggestions'>) => (e: { target: { value: string } }) => { const value = e.target.value; edit((f) => ({ ...f, [key]: value })); };
  const setSuggestion = (i: number, patch: Partial<Form['suggestions'][number]>) => edit((f) => ({ ...f, suggestions: f.suggestions.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));
  const max = options?.limits.suggestions ?? 4;
  async function send() {
    setBusy(true);
    try {
      if (!(await flush())) return;
      const res = await submit({ requestId: detail.id });
      if (res.ok) { setError(''); onNotice('Sent for approval. You’ll see the decision here.'); } else setError(res.message);
    } catch (cause) { setError(requestErrorMessage(cause)); } finally { setBusy(false); }
  }
  const locations = [...(options?.locations ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const personFlag = (i: number) => detail.findings.find((f) => f.id === `req-person-${i}`);
  return <article className="rc-profile rq-edit">
    <header className="rc-profile-head"><div><h2>{form.title || 'Untitled request'}</h2><p className="rc-fine">Requested by {detail.author}</p></div><Badge status={detail.status} /></header>
    <LatestNote detail={detail} />
    <section className="rq-sec"><h3>The role</h3>
      <div className="rc-field"><label htmlFor="rq-title">Role title</label><input id="rq-title" className="rc-input" value={form.title} maxLength={options?.limits.title ?? 120} onChange={field('title')} /></div>
      <div className="rc-field"><label htmlFor="rq-why">Why it’s needed</label><textarea id="rq-why" className="rc-input" rows={3} value={form.reason} maxLength={options?.limits.reason ?? 600} placeholder="e.g. Overnight exceptions doubled; we need tools that decide what a person checks." onChange={field('reason')} /></div>
      <div className="rc-job-details">
        <div className="rc-field"><label htmlFor="rq-headcount">Headcount</label><input id="rq-headcount" className="rc-input" type="number" min={1} step={1} value={form.headcount} onChange={field('headcount')} /></div>
        <div className="rc-field"><label htmlFor="rq-start">Target start</label><input id="rq-start" className="rc-input" type="date" value={form.start} onChange={field('start')} /></div>
        <div className="rc-field"><label htmlFor="rq-location">State or territory</label><select id="rq-location" value={form.location} onChange={field('location')}>
          {locations.map((l) => <option key={l.code} value={l.code}>{l.name}{l.ratingsOn ? ' · AI ratings on' : ''}</option>)}
        </select></div>
        <div className="rc-field"><label htmlFor="rq-city">City <em>(optional)</em></label><input id="rq-city" className="rc-input" value={form.city} maxLength={options?.limits.city ?? 80} onChange={field('city')} /></div>
        <fieldset className="rc-field"><legend>Pay range</legend><div className="rc-pay-range">
          <label><span className="rc-sr">Minimum pay in dollars</span><input className="rc-input" type="number" min={0} step={1} placeholder="Minimum" value={form.payMin} onChange={field('payMin')} /></label><span>to</span>
          <label><span className="rc-sr">Maximum pay in dollars</span><input className="rc-input" type="number" min={0} step={1} placeholder="Maximum" value={form.payMax} onChange={field('payMax')} /></label>
        </div></fieldset>
        <div className="rc-field"><label htmlFor="rq-period">Pay period</label><select id="rq-period" value={form.payPeriod} onChange={field('payPeriod')}><option value="year">Per year</option><option value="hour">Per hour</option></select></div>
      </div>
    </section>
    <section className="rq-sec"><div className="rc-row between"><h3>Requirements</h3><span className="rc-fine">4 core · {form.suggestions.length} of {max} suggested</span></div>
      <ul className="rq-reqs"><CoreList options={options} /></ul>
      {form.suggestions.length > 0 && <ol className="rc-req-list">{form.suggestions.map((s, i) => {
        const flag = personFlag(i);
        return <li key={i} className="rc-req">
          <span className="rc-req-n" aria-hidden="true">{i + 5}</span>
          <div className="rc-req-main">
            <div className="rc-field"><label htmlFor={`rq-rn-${i}`}>Name</label><input id={`rq-rn-${i}`} className="rc-input" value={s.name} maxLength={options?.limits.suggestionName ?? 60} placeholder="e.g. Reporting and dashboards" onChange={(e) => setSuggestion(i, { name: e.target.value })} /></div>
            <div className="rc-field"><label htmlFor={`rq-rd-${i}`}>What evidence shows this</label><input id={`rq-rd-${i}`} className="rc-input" value={s.evidence} maxLength={options?.limits.suggestionEvidence ?? 160} placeholder="e.g. A dashboard other people rely on to plan work" onChange={(e) => setSuggestion(i, { evidence: e.target.value })} /></div>
            {flag && <p className="rc-req-warn">{flag.text}</p>}
          </div>
          <div className="rc-req-side"><button type="button" className="rc-icon-btn" aria-label={`Remove ${s.name || `requirement ${i + 5}`}`} onClick={() => edit((f) => ({ ...f, suggestions: f.suggestions.filter((_, j) => j !== i) }))}>×</button></div>
        </li>;
      })}</ol>}
      <div className="rq-add"><button type="button" className="rc-btn small" disabled={form.suggestions.length >= max} onClick={() => edit((f) => ({ ...f, suggestions: [...f.suggestions, { name: '', evidence: '' }] }))}>+ Suggest a requirement</button></div>
    </section>
    <section className="rq-sec"><h3>Before you send</h3>
      {detail.findings.length ? <ul className="rq-check">{detail.findings.map((f) => <li key={f.id}>{f.text}</li>)}</ul> : <p className="rq-ready">Ready to send for approval.</p>}
    </section>
    <section className="rq-sec"><h3>History</h3><History detail={detail} /></section>
    <p className="rc-error" role="alert">{error}</p>
    <div className="rc-actionbar"><button type="button" className="rc-btn primary" disabled={busy} onClick={() => void send()}>{detail.status === 'changes' ? 'Resubmit for approval' : 'Send for approval'}</button><span className="rc-fine">Changes save as you type.</span></div>
  </article>;
}

/** Request a role (prototype `rq-new`): a title first; the rest is written in the editor. */
function NewRequestDialog({ companyId, onClose, onCreated }: { companyId: string; onClose: () => void; onCreated: (id: string) => void }) {
  const create = useMutation(api.employer.requests.create);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const title = String(new FormData(e.currentTarget).get('title') ?? '');
    setBusy(true); setError('');
    try {
      const res = await create({ companyId: companyId as never, title });
      if (res.ok) onCreated(res.requestId); else { setError(res.message); setBusy(false); }
    } catch (cause) { setError(requestErrorMessage(cause)); setBusy(false); }
  }
  return <Dialog title="Request a role" id="rq-new-heading" onClose={onClose}>
    <form id="rq-new-form" onSubmit={(e) => void submit(e)} noValidate>
      <div className="rc-field"><label htmlFor="rq-new-title">Role title</label><input id="rq-new-title" className="rc-input" name="title" required maxLength={120} placeholder="e.g. Freight Exceptions Analyst" /></div>
      <p className="rc-fine">Next, add why it’s needed, headcount, start, location, pay and any requirements you’d suggest.</p>
      <p className="rc-error" role="alert">{error}</p>
      <div className="rc-dialog-foot"><button type="button" className="rc-btn quiet" onClick={onClose}>Cancel</button><button type="submit" className="rc-btn primary" disabled={busy}>Start a draft</button></div>
    </form>
  </Dialog>;
}

/** Requests (prototype `managerRqPage`): the hiring manager's own requests, and the editor for a draft. */
export function ManagerRequestsPage() {
  const home = useQuery(api.employer.requests.home, {});
  const options = useQuery(api.employer.requests.formOptions, {});
  const rows = home?.state === 'author' ? home.requests : undefined;
  const [selected, setSelected] = useSelection(rows);
  const detail = useQuery(api.employer.requests.get, selected ? { requestId: selected } : 'skip');
  const withdraw = useMutation(api.employer.requests.withdraw);
  const startAgain = useMutation(api.employer.requests.startAgain);
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  if (home === undefined) return <ManagerFrame><p className="rc-loading" role="status">Loading…</p></ManagerFrame>;
  if (home.state !== 'author') {
    return <ManagerFrame><section className="rc-sheet"><h2>Requests are written by hiring managers</h2><p className="rc-fine">Ask an Admin on your team to give you the Hiring manager role.</p></section></ManagerFrame>;
  }
  const act = (run: () => Promise<unknown>, text: string) => { setError(''); setNotice(''); run().then(() => setNotice(text), (cause) => setError(requestErrorMessage(cause))); };
  const mgrBar = detail && (detail.can.withdraw || detail.can.restart) && <div className="rq-mgr-actions">
    {detail.can.withdraw && <button type="button" className="rc-btn" onClick={() => act(() => withdraw({ requestId: detail.id }), 'Request withdrawn. It stays in your list with its history.')}>Withdraw request</button>}
    {detail.can.restart && <button type="button" className="rc-btn primary" onClick={() => act(async () => { const res = await startAgain({ requestId: detail.id }); setSelected(res.requestId); }, 'New draft started from the earlier request.')}>Start again from this</button>}
  </div>;
  return <ManagerFrame actions={<button type="button" className="rc-btn primary" onClick={() => setCreating(true)}>+ Request a role</button>}>
    <p className="rc-saved" role="status">{notice}</p><p className="rc-error" role="alert">{error}</p>
    <div className={`rc-review${selected ? ' has-sel' : ''}`}>
      <section className="rc-cands" aria-label="Your requests">{home.requests.length
        ? <RequestList rows={home.requests} selected={selected} onOpen={(id) => { setNotice(''); setError(''); setSelected(id); }} label="Your requests" />
        : <Empty title="No requests yet." text="Request a role and it appears here." />}
        {home.more && <p className="rc-fine">Showing your {home.requests.length} most recent requests.</p>}
      </section>
      <section className="rc-detail" aria-label="Selected request">
        {selected && <button type="button" className="rc-link rq-back" onClick={() => setSelected(null)}>← Requests</button>}
        {!selected ? <Empty title="Pick a request." text="Open one to see where it is." />
          : !detail ? <p className="rc-loading" role="status">Loading…</p>
            : <>{detail.can.edit ? <RequestEditor key={detail.id} detail={detail} options={options} onNotice={setNotice} /> : <RequestView detail={detail} options={options} admin={false} />}{mgrBar}</>}
      </section>
    </div>
    {creating && <NewRequestDialog companyId={home.companyId} onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); setSelected(id); setNotice('Draft started. Only your team sees it.'); }} />}
  </ManagerFrame>;
}

function ApproveDialog({ detail, onClose, onDone }: { detail: Detail; onClose: () => void; onDone: (jobId: string) => void }) {
  const approve = useMutation(api.employer.requests.approve);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function confirm() {
    setBusy(true); setError('');
    try { const res = await approve({ requestId: detail.id }); if (res.ok) onDone(res.jobId); else { setError(res.message); setBusy(false); } } catch (cause) { setError(requestErrorMessage(cause)); setBusy(false); }
  }
  return <Dialog title={`Approve “${detail.title}”?`} id="rq-approve-heading" onClose={onClose}>
    <ul className="rc-ticks">
      <li><span aria-hidden="true">✓</span>A draft job is created from this request: title, reason, location, pay, headcount and requirements.</li>
      <li><span aria-hidden="true">✓</span>Nothing is published. You edit and publish the job when it’s ready.</li>
      <li><span aria-hidden="true">✓</span>{detail.author} sees it was approved.</li>
    </ul>
    <p className="rc-error" role="alert">{error}</p>
    <div className="rc-dialog-foot"><button type="button" className="rc-btn quiet" onClick={onClose}>Cancel</button><button type="button" className="rc-btn primary" disabled={busy} onClick={() => void confirm()}>Approve and create draft job</button></div>
  </Dialog>;
}

function NoteDialog({ detail, choice, onClose, onDone }: { detail: Detail; choice: 'changes' | 'decline'; onClose: () => void; onDone: () => void }) {
  const decide = useMutation(api.employer.requests.decide);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const changes = choice === 'changes';
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const note = String(new FormData(e.currentTarget).get('note') ?? '');
    setBusy(true); setError('');
    try { const res = await decide({ requestId: detail.id, choice, note }); if (res.ok) onDone(); else { setError(res.message); setBusy(false); } } catch (cause) { setError(requestErrorMessage(cause)); setBusy(false); }
  }
  return <Dialog title={changes ? `Ask for changes to “${detail.title}”` : `Decline “${detail.title}”?`} id="rq-note-heading" onClose={onClose}>
    <form id="rq-note-form" onSubmit={(e) => void submit(e)} noValidate>
      <div className="rc-field"><label htmlFor="rq-note">{changes ? 'What should change' : 'Reason'}</label>
        <textarea id="rq-note" className="rc-input" name="note" rows={3} maxLength={400} required placeholder={changes ? 'e.g. Confirm the pay range with finance before we draft the job.' : 'e.g. The budget for this role moved to next year.'} />
        <small>{detail.author} sees this note.{changes ? '' : ' Declining creates nothing.'}</small></div>
      <p className="rc-error" role="alert">{error}</p>
      <div className="rc-dialog-foot"><button type="button" className="rc-btn quiet" onClick={onClose}>Cancel</button><button type="submit" className="rc-btn primary" disabled={busy}>{changes ? 'Ask for changes' : 'Decline request'}</button></div>
    </form>
  </Dialog>;
}

/** Requests (prototype `recruiterRqPage`): the Admin's approval queue. Only an Admin reaches it (the server gate). */
export function RecruiterRequestsPage() {
  const home = useQuery(api.employer.requests.home, {});
  const options = useQuery(api.employer.requests.formOptions, {});
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const all = home?.state === 'decider' ? home.requests : undefined;
  const rows = all ? (filter === 'all' ? all : all.filter((r) => r.status === 'submitted')) : undefined;
  const [selected, setSelected] = useSelection(rows);
  const detail = useQuery(api.employer.requests.get, selected ? { requestId: selected } : 'skip');
  const [dialog, setDialog] = useState<'approve' | 'changes' | 'decline' | null>(null);
  const [notice, setNotice] = useState<{ text: string; jobId?: string } | null>(null);
  const jobsLink = <a className="rc-btn" href="/recruiter/jobs">Jobs</a>;
  if (home === undefined) return <RecruiterFrame title="Requests" lead="" current="company"><p className="rc-loading" role="status">Loading…</p></RecruiterFrame>;
  if (home.state !== 'decider' || !rows || !all) {
    return <RecruiterFrame title="Requests" lead="" current="company"><section className="rc-sheet"><h2>Requests are decided by Admins</h2><p className="rc-fine">Your company’s Admins approve the roles hiring managers ask for.</p></section></RecruiterFrame>;
  }
  const blocker = detail?.blocker ? BLOCKER_NOTE[detail.blocker] : null;
  const bar = detail?.can.decide ? <div className="rc-actionbar">
    <button type="button" className="rc-btn primary" onClick={() => setDialog('approve')}>✓ Approve</button>
    <button type="button" className="rc-btn" onClick={() => setDialog('changes')}>Ask for changes</button>
    <button type="button" className="rc-btn quiet" onClick={() => setDialog('decline')}>Decline</button>
  </div> : blocker ? <p className="rc-callout warn" role="note"><span>{blocker.text} <a href={blocker.href}>{blocker.link}</a></span></p> : undefined;
  return <RecruiterFrame title="Requests" lead={QUEUE_LEAD} current="company" actions={jobsLink}>
    <p className="rc-saved" role="status">{notice?.text}{notice?.jobId && <> <a href={`/recruiter/jobs/${notice.jobId}`}>Open job</a></>}</p>
    {!home.canDecide && <p className="rc-callout">Your company names one approver in Settings. Only they decide requests.</p>}
    <div className={`rc-review${selected ? ' has-sel' : ''}`}>
      <section className="rc-cands" aria-label="Requests">
        <div className="rc-tabs rq-tabs" role="group" aria-label="Request status">{queueTabs(all.map((r) => r.status)).map((t) => <button key={t.id} type="button" aria-pressed={filter === t.id} onClick={() => { setFilter(t.id); setSelected(null); }}>{t.label}<i>{t.count}</i></button>)}</div>
        {rows.length ? <RequestList rows={rows} selected={selected} onOpen={(id) => { setNotice(null); setSelected(id); }} label="Requests" />
          : filter === 'open' ? <Empty title="Nothing waiting." text="New requests from hiring managers appear here." /> : <Empty title="No requests yet." text="When a hiring manager sends a request, it appears here." />}
        {home.more && <p className="rc-fine">Showing the {all.length} most recently sent requests.</p>}
      </section>
      <section className="rc-detail" aria-label="Selected request">
        {selected && <button type="button" className="rc-link rq-back" onClick={() => setSelected(null)}>← Requests</button>}
        {!selected ? <Empty title="Pick a request." text="Open one to approve it, ask for changes or decline it." />
          : !detail ? <p className="rc-loading" role="status">Loading…</p> : <RequestView detail={detail} options={options} admin bar={bar} />}
      </section>
    </div>
    {dialog === 'approve' && detail && <ApproveDialog detail={detail} onClose={() => setDialog(null)} onDone={(jobId) => { setDialog(null); setNotice({ text: 'Approved. A draft job is ready to edit.', jobId }); }} />}
    {(dialog === 'changes' || dialog === 'decline') && detail && <NoteDialog detail={detail} choice={dialog} onClose={() => setDialog(null)} onDone={() => { const changes = dialog === 'changes'; setDialog(null); setNotice({ text: changes ? 'Sent back for changes.' : 'Declined. Nothing was created.' }); }} />}
  </RecruiterFrame>;
}
