'use client';

import { useMutation, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../../../convex/_generated/api';
import { NOT_ASSESSED, OWN_TAG, dateOf, jobErrorMessage, jobLead, plural, publishStatus, weightLine } from '../../lib/recruiter/job-copy';
import { RecruiterFrame } from './frame';
import { InviteRail } from './invite-dialog';
import { CloseJobDialog } from './jobs-page';

type Job = NonNullable<FunctionReturnType<typeof api.employer.jobs.get>>;
type Draft = Job['draft'];
type FormOptions = FunctionReturnType<typeof api.employer.jobs.formOptions>;

/** One requirement row as the page holds it: inputs keep what was typed; the server checks and keys it on save. */
interface Row { kind: 'core' | 'own'; key: string; name: string; evidence: string; weight: string; justification: string | null }
interface Form {
  title: string; description: string; location: string; city: string; employmentType: string; workMode: string;
  payMin: string; payMax: string; payPeriod: 'year' | 'hour'; openings: string; minSamples: number; rows: Row[];
}

const toForm = (d: Draft): Form => ({
  title: d.title, description: d.description, location: d.location, city: d.city, employmentType: d.employmentType, workMode: d.workMode,
  payMin: d.payMin === null ? '' : String(d.payMin), payMax: d.payMax === null ? '' : String(d.payMax), payPeriod: d.payPeriod,
  openings: String(d.openings), minSamples: d.minSamples,
  rows: d.requirements.map((r) => ({ kind: r.kind, key: r.key, name: r.name, evidence: r.evidence, weight: String(r.weight), justification: r.justification })),
});

const asNumber = (s: string) => (s.trim() === '' ? NaN : Number(s));
const toContent = (f: Form) => ({
  title: f.title, description: f.description, location: f.location, city: f.city, employmentType: f.employmentType, workMode: f.workMode,
  payMin: f.payMin.trim() === '' ? null : Number(f.payMin), payMax: f.payMax.trim() === '' ? null : Number(f.payMax), payPeriod: f.payPeriod,
  openings: asNumber(f.openings), minSamples: f.minSamples,
  requirements: f.rows.map((r) => (r.kind === 'core'
    ? { kind: 'core' as const, key: r.key, weight: asNumber(r.weight), justification: r.justification }
    : { kind: 'own' as const, name: r.name, evidence: r.evidence, weight: asNumber(r.weight), justification: r.justification })),
});

const SPREAD = 'Emphasis spread evenly. Adjust it if some requirements matter more.';
const SCALED = 'Emphasis scaled to fit each range, keeping your proportions where it can.';
const SAVE_DELAY = 600;

/**
 * The job editor (prototype jobPage, reqEditor and the clarity-check rail). The page holds what is being typed and
 * saves it after a short pause; findings, weights, flags, suggestions and whether it may publish all come back from the
 * server, which checks the content again on every save.
 */
export function JobEditor({ jobId }: { jobId: string }) {
  const job = useQuery(api.employer.jobs.get, { jobId });
  const options = useQuery(api.employer.jobs.formOptions, {}) as FormOptions | undefined;
  if (job === undefined) return <RecruiterFrame title="Job" lead="" current="jobs"><p className="rc-loading" role="status">Loading…</p></RecruiterFrame>;
  return <Editor job={job} options={options} />;
}

function Editor({ job, options }: { job: Job; options: FormOptions | undefined }) {
  const save = useMutation(api.employer.jobs.save);
  const publish = useMutation(api.employer.jobs.publish);
  const reopen = useMutation(api.employer.jobs.reopen);
  const [form, setForm] = useState<Form>(() => toForm(job.draft));
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [closing, setClosing] = useState(false);
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
  const [focusRow, setFocusRow] = useState<number | null>(null);
  const formRef = useRef(form);
  const edits = useRef(0);
  const dirty = useRef(false);
  const waitFor = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const closed = job.status === 'closed';

  // Take the server's copy whenever nothing typed is waiting and it includes the last save (spread weights, keys).
  const [synced, setSynced] = useState(0);
  useEffect(() => {
    if (dirty.current || job.updatedAt < waitFor.current) return;
    const next = toForm(job.draft);
    formRef.current = next;
    setForm(next);
  }, [job.updatedAt, job.draft, synced]);

  const flush = useCallback((rebalance?: 'spread' | 'scale'): Promise<boolean> => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const run = chain.current.then(async () => {
      const at = edits.current;
      setSaving(true);
      try {
        const { updatedAt } = await save({ jobId: job.id, content: toContent(formRef.current), ...(rebalance ? { rebalance } : {}) });
        setError('');
        if (edits.current === at) { dirty.current = false; waitFor.current = updatedAt; setSynced((n) => n + 1); }
        return true;
      } catch (cause) {
        setError(jobErrorMessage(cause));
        return false;
      } finally { setSaving(false); }
    });
    chain.current = run.catch(() => undefined);
    return run;
  }, [job.id, save]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  function edit(change: (f: Form) => Form, how: 'later' | 'now' | 'spread' | 'scale' = 'later') {
    if (closed) return;
    const next = change(formRef.current);
    formRef.current = next;
    setForm(next);
    dirty.current = true;
    edits.current += 1;
    setNote(how === 'spread' ? SPREAD : how === 'scale' ? SCALED : '');
    if (how === 'later') {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), SAVE_DELAY);
    } else void flush(how === 'now' ? undefined : how);
  }
  const field = <K extends keyof Form>(key: K) => (value: Form[K]) => edit((f) => ({ ...f, [key]: value }));
  const setRow = (i: number, patch: Partial<Row>) => edit((f) => ({ ...f, rows: f.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));

  useEffect(() => {
    if (focusRow === null) return;
    document.getElementById(`req-name-${focusRow}`)?.focus();
    setFocusRow(null);
  }, [focusRow, form.rows.length]);

  const ownCount = form.rows.filter((r) => r.kind === 'own').length;
  const ownMax = options?.limits.ownMax ?? 4;
  function addOwn(name = '', evidence = '', focus = true) {
    if (ownCount >= ownMax) return;
    const at = formRef.current.rows.length;
    edit((f) => ({ ...f, rows: [...f.rows, { kind: 'own', key: '', name, evidence, weight: '0', justification: null }] }), 'spread');
    if (focus) setFocusRow(at);
  }
  const removeRow = (i: number) => edit((f) => ({ ...f, rows: f.rows.filter((_, j) => j !== i) }), 'spread');
  function moveRow(i: number, d: -1 | 1) {
    const rows = formRef.current.rows, j = i + d;
    if (!rows[i] || !rows[j] || rows[i]!.kind === 'core' || rows[j]!.kind === 'core') return;
    edit((f) => { const next = [...f.rows]; [next[i], next[j]] = [next[j]!, next[i]!]; return { ...f, rows: next }; }, 'now');
  }
  function applyFix(ids: string[]) {
    edit((f) => {
      let description = f.description;
      for (const finding of job.findings.filter((x) => ids.includes(x.id) && x.to)) {
        description = finding.from ? description.replace(finding.from, finding.to!) : `${description}\n\n${finding.to}`;
      }
      return { ...f, description };
    }, 'now');
    setNote('Applied.');
  }

  async function doPublish() {
    if (!(await flush())) return;
    try { await publish({ jobId: job.id }); setNote(job.status === 'published' ? 'Job updated.' : 'Job published.'); } catch (cause) { setError(jobErrorMessage(cause)); }
  }
  async function doReopen() {
    try { await reopen({ jobId: job.id }); setNote('Reopened as a draft.'); } catch (cause) { setError(jobErrorMessage(cause)); }
  }

  const live = job.status === 'published' && !job.dirty;
  const mustFix = job.findings.filter((f) => f.required).length;
  const weightsOk = job.weights.problem === null;
  const ready = job.canPublish && weightsOk && mustFix === 0 && !closed && !(job.status === 'published' && !job.dirty);
  const locations = [...(options?.locations ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const ratingsOn = locations.find((l) => l.code === form.location)?.ratingsOn ?? job.ratingsOn;
  const suggestions = job.suggestions.filter((s) => !dismissed.has(s.key) && !form.rows.some((r) => r.name.trim().toLowerCase() === s.name.toLowerCase())).slice(0, 6);
  const fixable = job.findings.filter((f) => f.to);
  const [coreLo, coreHi] = options?.limits.core ?? [10, 50];
  const [ownLo, ownHi] = options?.limits.own ?? [5, 20];

  return <RecruiterFrame title="Job" lead={jobLead(job.status, job.dirty)} current="jobs"
    actions={<a className="rc-btn quiet small" href="/recruiter/jobs">All jobs</a>}>
    <p className="rc-sr" role="status" aria-live="polite">{saving ? 'Saving…' : note}</p>
    <div className="rc-split">
      <section className="rc-stack">
        <div className="rc-sheet">
          <div className="rc-field"><label htmlFor="job-title">Job title</label><input id="job-title" className="rc-input" value={form.title} maxLength={options?.limits.title ?? 120} disabled={closed} onChange={(e) => field('title')(e.target.value)} /></div>
          <div className="rc-field"><label htmlFor="job-location">Location</label><select id="job-location" value={form.location} disabled={closed} onChange={(e) => field('location')(e.target.value)}>
            {!locations.some((l) => l.code === form.location) && <option value={form.location}>{job.place}</option>}
            {locations.map((l) => <option key={l.code} value={l.code}>{l.name}{l.ratingsOn ? ' · AI ratings on' : ''}</option>)}
          </select></div>
          <div className="rc-field"><label htmlFor="job-city">City <em>(optional)</em></label><input id="job-city" className="rc-input" value={form.city} maxLength={options?.limits.city ?? 80} placeholder="e.g. Austin" disabled={closed} onChange={(e) => field('city')(e.target.value)} /></div>
          <p className="rc-fine rc-job-ratings">AI ratings: {ratingsOn ? 'on' : 'off'}</p>
          <div className="rc-job-details">
            <div className="rc-field"><label htmlFor="job-employment-type">Employment type</label><select id="job-employment-type" value={form.employmentType} disabled={closed} onChange={(e) => field('employmentType')(e.target.value)}>{(options?.employmentTypes ?? [form.employmentType]).map((x) => <option key={x}>{x}</option>)}</select></div>
            <div className="rc-field"><label htmlFor="job-work-mode">Work arrangement</label><select id="job-work-mode" value={form.workMode} disabled={closed} onChange={(e) => field('workMode')(e.target.value)}>{(options?.workModes ?? [form.workMode]).map((x) => <option key={x}>{x}</option>)}</select></div>
            <fieldset className="rc-field"><legend>Pay range <em>(needed to publish)</em></legend><div className="rc-pay-range">
              <label><span className="rc-sr">Minimum pay in dollars</span><input id="job-pay-min" className="rc-input" type="number" min={0} step={1} placeholder="Minimum" value={form.payMin} disabled={closed} onChange={(e) => field('payMin')(e.target.value)} /></label><span>to</span>
              <label><span className="rc-sr">Maximum pay in dollars</span><input id="job-pay-max" className="rc-input" type="number" min={0} step={1} placeholder="Maximum" value={form.payMax} disabled={closed} onChange={(e) => field('payMax')(e.target.value)} /></label>
            </div></fieldset>
            <div className="rc-field"><label htmlFor="job-pay-period">Pay period</label><select id="job-pay-period" value={form.payPeriod} disabled={closed} onChange={(e) => field('payPeriod')(e.target.value === 'hour' ? 'hour' : 'year')}><option value="year">Per year</option><option value="hour">Per hour</option></select></div>
            <div className="rc-field"><label htmlFor="job-openings">Number of openings</label><input id="job-openings" className="rc-input" type="number" min={1} step={1} value={form.openings} disabled={closed} onChange={(e) => field('openings')(e.target.value)} /></div>
          </div>
          <div className="rc-field"><label htmlFor="job-description">Description</label><textarea id="job-description" className="rc-input" rows={11} maxLength={options?.limits.description ?? 5000} value={form.description} disabled={closed} onChange={(e) => field('description')(e.target.value)} /></div>
        </div>
        {ratingsOn && <div className="rc-sheet"><div className="rc-field"><label htmlFor="job-min">Samples needed for “enough evidence”</label>
          <select id="job-min" value={form.minSamples} disabled={closed} onChange={(e) => field('minSamples')(Number(e.target.value))}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{plural(n, 'approved sample')}</option>)}</select>
          <small>Only groups profiles. It never hides or rejects anyone.</small></div></div>}

        <div className="rc-sheet rc-req-editor" id="req-editor">
          <div className="rc-row between"><h2>Requirements</h2><span className="rc-fine">4 core · {ownCount} of {ownMax} your own</span></div>
          <p className="rc-fine">Every job is read against the four core AI-readiness requirements. Add up to {ownMax} of your own for this role. Each requirement is assessed on its own. Emphasis shows how much each one matters to this job; it never adds up to an overall score and never orders candidates.</p>
          {job.status === 'published' && <p className="rc-callout"><span>Candidates and reviewers keep seeing the published requirements until you update the job.</span></p>}
          <ol className="rc-req-list">
            {form.rows.map((r, i) => {
              const core = r.kind === 'core';
              const [lo, hi] = core ? [coreLo, coreHi] : [ownLo, ownHi];
              const label = r.name || `requirement ${i + 1}`;
              const flag = job.requirementFlags[i] ?? null;
              const savedKey = job.draft.requirements[i]?.key ?? '';
              const firstOwn = i > 0 && form.rows[i - 1]!.kind === 'core';
              return <li key={i} className={`rc-req${core ? ' is-core' : ''}`}>
                <span className="rc-req-n" aria-hidden="true">{i + 1}</span>
                <div className="rc-req-main">
                  {core ? <>
                    <div className="rc-req-core-name"><strong>{r.name}</strong><span className="rc-badge ok">Core</span></div>
                    <p className="rc-fine">{r.evidence}</p>
                  </> : <>
                    <div className="rc-field"><label htmlFor={`req-name-${i}`}>Name</label><input id={`req-name-${i}`} className="rc-input" value={r.name} maxLength={options?.limits.requirementName ?? 60} placeholder="e.g. Reporting and dashboards" disabled={closed} onChange={(e) => setRow(i, { name: e.target.value })} /></div>
                    <div className="rc-field"><label htmlFor={`req-evidence-${i}`}>What evidence shows this</label><input id={`req-evidence-${i}`} className="rc-input" value={r.evidence} maxLength={options?.limits.requirementEvidence ?? 160} placeholder="e.g. A dashboard other people rely on to plan work" disabled={closed} onChange={(e) => setRow(i, { evidence: e.target.value })} /></div>
                    <p className="rc-req-tag"><span className="rc-badge">{OWN_TAG}</span></p>
                    {flag
                      ? <p className="rc-req-warn">“{flag.word}” is about {flag.what}, not the work. Say what the work should show.</p>
                      : r.name.trim() && r.evidence.trim() && !job.assessedKeys.includes(savedKey) && <p className="rc-fine rc-req-new">Candidates show “{NOT_ASSESSED}” for this until their evidence is assessed against it. It never counts as a low rating.</p>}
                  </>}
                </div>
                <div className="rc-req-side">
                  <label className="rc-wrow"><span>Emphasis<small>{lo}–{hi}%</small></span>
                    <input className="rc-input" type="number" min={lo} max={hi} aria-label={`${label} emphasis`} value={r.weight} disabled={closed} onChange={(e) => setRow(i, { weight: e.target.value })} /></label>
                  {!core && <div className="rc-req-moves">
                    <button type="button" className="rc-icon-btn" aria-label={`Move ${label} up`} disabled={closed || firstOwn} onClick={() => moveRow(i, -1)}>↑</button>
                    <button type="button" className="rc-icon-btn" aria-label={`Move ${label} down`} disabled={closed || i === form.rows.length - 1} onClick={() => moveRow(i, 1)}>↓</button>
                    <button type="button" className="rc-icon-btn" aria-label={`Remove ${label}`} disabled={closed} onClick={() => removeRow(i)}>×</button>
                  </div>}
                </div>
              </li>;
            })}
          </ol>
          <div className="rc-row between rc-req-foot">
            <button type="button" className="rc-btn small" disabled={closed || ownCount >= ownMax} onClick={() => addOwn()}>+ Add your own requirement</button>
            <span id="weight-status" className={weightsOk ? 'rc-fine' : 'rc-error rc-weight-bad'}>{weightLine(job.weights.total, weightsOk)}</span>
            {!closed && <span className="rc-row">
              {!weightsOk && <button type="button" className="rc-btn small" onClick={() => edit((f) => f, 'scale')}>Scale to fit</button>}
              <button type="button" className="rc-link" onClick={() => edit((f) => f, 'spread')}>Spread evenly</button>
            </span>}
          </div>
          {!closed && suggestions.length > 0 && <div className="rc-req-sugs">
            <h3>{job.suggestionsFromDescription ? 'Suggested for this role' : 'Common role requirements'}</h3>
            <p className="rc-fine">Add up to {ownMax} of your own, as they are or edited. Nothing is added until you choose.</p>
            {suggestions.map((s) => <div key={s.key} className="rc-req-sug">
              <div><strong>{s.name}</strong><span>{s.evidence}</span></div>
              <div className="rc-row">
                <button type="button" className="rc-btn small" disabled={ownCount >= ownMax} aria-label={`Add ${s.name}`} onClick={() => addOwn(s.name, s.evidence, false)}>Add</button>
                <button type="button" className="rc-btn quiet small" disabled={ownCount >= ownMax} aria-label={`Add and edit ${s.name}`} onClick={() => addOwn(s.name, s.evidence, true)}>Add and edit</button>
                <button type="button" className="rc-icon-btn" aria-label={`Dismiss ${s.name}`} onClick={() => setDismissed((d) => new Set(d).add(s.key))}>×</button>
              </div>
            </div>)}
          </div>}
        </div>
      </section>

      <aside className="rc-rail">
        <div className="rc-rail-card"><h3>Clarity check</h3>
          <div id="job-findings">
            {job.findings.length === 0 && <p className="rc-callout ok"><span>No issues found.</span></p>}
            {job.findings.map((f) => <div key={f.id} className="rc-finding">
              <div className="rc-row between"><strong>{f.title}</strong><span className={`rc-badge${f.required ? ' warn' : ''}`}>{f.required ? 'Required' : 'Suggestion'}</span></div>
              <p>{f.text}</p>
              {f.from && <p className="rc-swap">“{f.from}” → “{f.to}”</p>}
              {f.to && !closed && <button type="button" className="rc-btn small" aria-label={`Apply: ${f.title}`} onClick={() => applyFix([f.id])}>Apply</button>}
            </div>)}
            {fixable.length > 1 && !closed && <button type="button" className="rc-btn small wide" onClick={() => applyFix(fixable.map((f) => f.id))}>Apply all suggestions</button>}
          </div>
          <p className="rc-fine">These checks help make the role clear and specific.</p>
        </div>
        <div className="rc-rail-card rc-publish">
          {closed ? <>
            <p className="rc-callout"><span>Closed {job.closedAt !== null ? dateOf(job.closedAt) : ''}. Reopen it as a draft to edit and publish again.</span></p>
            <button type="button" className="rc-btn primary wide" onClick={() => void doReopen()}>Reopen as draft</button>
          </> : live ? <>
            <p className="rc-callout ok"><span>This job is published and visible to candidates.</span></p>
            <button type="button" className="rc-btn quiet wide" onClick={() => setClosing(true)}>Close job</button>
          </> : <>
            <p id="publish-status" className="rc-fine">{publishStatus(job.canPublish, weightsOk, mustFix)}</p>
            <button type="button" id="publish-job" className="rc-btn primary wide" disabled={!ready || saving} onClick={() => void doPublish()}>{job.status === 'published' ? 'Update job' : 'Publish job'}</button>
            {job.status === 'published' && <button type="button" className="rc-btn quiet wide" onClick={() => setClosing(true)}>Close job</button>}
          </>}
          <p className="rc-error" role="alert">{error}</p>
        </div>
        {job.status !== 'draft' && <InviteRail jobId={job.id} />}
      </aside>
    </div>
    {closing && <CloseJobDialog jobId={job.id} title={job.draft.title} reveals={job.reveals} revealsMore={job.revealsMore} onClose={() => setClosing(false)} />}
  </RecruiterFrame>;
}
