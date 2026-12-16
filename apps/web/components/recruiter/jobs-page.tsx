'use client';

import { useMutation, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api } from '../../../../convex/_generated/api';
import { CLOSE_REASON_COPY, STATUS_BADGE, countLabel, dateOf, jobErrorMessage, plural, type JobStatus } from '../../lib/recruiter/job-copy';
import { useWorkspaceAccount } from '../workspace/workspace-account';
import { Dialog, RecruiterFrame } from './frame';

type Home = FunctionReturnType<typeof api.employer.jobs.home>;
type JobRow = Extract<Home, { state: 'jobs' }>['jobs'][number];
type FormOptions = FunctionReturnType<typeof api.employer.jobs.formOptions>;

export function StatusBadge({ status, dirty = false }: { status: JobStatus; dirty?: boolean }) {
  const [label, tone] = STATUS_BADGE[status];
  return <span className={`rc-badge ${tone}`}>{status === 'published' && dirty ? 'Published · unpublished edits' : label}</span>;
}

/** Jobs (prototype jobs.js): every job with its status, reveals, and the actions its status allows. */
export function JobsPage() {
  const home = useQuery(api.employer.jobs.home, {});
  const [creating, setCreating] = useState(false);
  const [closing, setClosing] = useState<JobRow | null>(null);
  // Q1: the Requests link is for Admins (prototype `rqNavButton`); the server gate refuses the queue to anyone else.
  const admin = useWorkspaceAccount()?.account?.as === 'admin';
  if (home === undefined) return <RecruiterFrame title="Jobs" lead="" current="jobs"><p className="rc-loading" role="status">Loading…</p></RecruiterFrame>;
  if (home.state !== 'jobs') {
    const [heading, text] = home.state === 'none'
      ? ['Set up your company first', 'Create your company or accept an invitation on Admin & team, then come back to post jobs.']
      : home.state === 'member'
        ? ['Jobs are managed by Admins and Recruiters', 'Your company’s Admins and Recruiters create, publish and close jobs.']
        : ['Recruiter session required', 'Sign in with a recruiter account to manage jobs.'];
    return <RecruiterFrame title="Jobs" lead="" current="jobs"><section className="rc-sheet"><h2>{heading}</h2><p className="rc-fine">{text}</p>{home.state === 'none' && <p><a className="rc-btn small" href="/recruiter/company">Open Admin &amp; team</a></p>}</section></RecruiterFrame>;
  }
  return <RecruiterFrame title="Jobs" lead="Each job has its own candidates, reveals and decisions." current="jobs"
    actions={<>{admin && <a className="rc-btn quiet" href="/recruiter/requests">Requests</a>}<button type="button" className="rc-btn primary" onClick={() => setCreating(true)}>+ New job</button></>}>
    <div className="rc-job-list">
      {home.jobs.length === 0 && <div className="rc-empty"><strong>No jobs yet.</strong><span>Create a job to write its brief and choose its requirements.</span></div>}
      {home.jobs.map((job) => <JobRowView key={job.id} job={job} onClose={() => setClosing(job)} />)}
    </div>
    {home.jobsMore && <p className="rc-fine">Showing your {home.jobs.length} most recently updated jobs.</p>}
    <p className="rc-fine">Closing a job hides its candidates and ends every reveal made for it. Decisions you recorded stay in your audit log.</p>
    {creating && <NewJobDialog companyId={home.companyId} onClose={() => setCreating(false)} />}
    {closing && <CloseJobDialog jobId={closing.id} title={closing.title} reveals={closing.reveals} revealsMore={closing.revealsMore} onClose={() => setClosing(null)} />}
  </RecruiterFrame>;
}

function JobRowView({ job, onClose }: { job: JobRow; onClose: () => void }) {
  const reopen = useMutation(api.employer.jobs.reopen);
  const [error, setError] = useState('');
  const href = `/recruiter/jobs/${job.id}`;
  const when = job.status === 'closed' && job.closedAt !== null ? `Closed ${dateOf(job.closedAt)}` : `Updated ${dateOf(job.updatedAt)}`;
  return <article className={`rc-job-row${job.status === 'closed' ? ' is-closed' : ''}`}>
    <div className="rc-job-main"><h3>{job.title}</h3><p className="rc-job-meta">{job.place} · {when}</p></div>
    <div className="rc-job-stats"><span><b>{countLabel(job.reveals, job.revealsMore)}</b> revealed</span></div>
    <StatusBadge status={job.status} dirty={job.dirty} />
    <div className="rc-row rc-job-actions">
      {job.status === 'closed' && <><a className="rc-btn small" href={href}>View</a><button type="button" className="rc-btn small" onClick={() => { setError(''); reopen({ jobId: job.id }).catch((e) => setError(jobErrorMessage(e))); }}>Reopen</button></>}
      {job.status === 'published' && <><a className="rc-btn small" href={href}>Edit</a><button type="button" className="rc-btn quiet small" onClick={onClose}>Close</button></>}
      {job.status === 'draft' && <a className="rc-btn primary small" href={href}>Edit</a>}
    </div>
    {error && <p className="rc-error" role="alert">{error}</p>}
  </article>;
}

/** New job (prototype new-job form): the role details and a brief; requirements come next, in the editor. */
function NewJobDialog({ companyId, onClose }: { companyId: string; onClose: () => void }) {
  const options = useQuery(api.employer.jobs.formOptions, {}) as FormOptions | undefined;
  const create = useMutation(api.employer.jobs.create);
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const text = (k: string) => String(fd.get(k) ?? '');
    const money = (k: string) => (text(k).trim() === '' ? null : Number(text(k)));
    setBusy(true); setError('');
    try {
      const { jobId } = await create({
        companyId: companyId as never, title: text('title'), description: text('description'), location: text('location'), city: text('city'),
        employmentType: text('employmentType'), workMode: text('workMode'), payMin: money('payMin'), payMax: money('payMax'),
        payPeriod: text('payPeriod') === 'hour' ? 'hour' : 'year', openings: Number(text('openings')),
      });
      router.push(`/recruiter/jobs/${jobId}`);
    } catch (cause) { setError(jobErrorMessage(cause)); setBusy(false); }
  }
  return <Dialog title="New job" id="new-job-heading" onClose={onClose} wide>
    <p className="rc-fine">Add the role details and a brief. Next you choose the job’s requirements: we suggest some from the description, and you accept or edit each one.</p>
    <form onSubmit={(e) => void submit(e)} noValidate>
      <div className="rc-field"><label htmlFor="nj-title">Job title</label><input id="nj-title" className="rc-input" name="title" required maxLength={options?.limits.title ?? 120} placeholder="e.g. Customer Support Engineer" /></div>
      <div className="rc-field"><label htmlFor="nj-description">Job description <em>(optional for a draft)</em></label><textarea id="nj-description" className="rc-input" name="description" rows={5} maxLength={options?.limits.description ?? 5000} placeholder="Describe the role, responsibilities, and what successful work looks like." /></div>
      <RoleFields options={options} prefix="nj" />
      <p className="rc-error" role="alert">{error}</p>
      <div className="rc-dialog-foot"><button type="button" className="rc-btn quiet" onClick={onClose}>Cancel</button><button type="submit" className="rc-btn primary" disabled={busy}>Create draft</button></div>
    </form>
  </Dialog>;
}

/** The role details grid shared by New job (uncontrolled form fields). */
function RoleFields({ options, prefix }: { options: FormOptions | undefined; prefix: string }) {
  const locations = [...(options?.locations ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  return <div className="rc-job-details">
    <div className="rc-field"><label htmlFor={`${prefix}-location`}>State or territory</label><select id={`${prefix}-location`} name="location" defaultValue="" required>
      <option value="">Choose a state or territory</option>
      {locations.map((l) => <option key={l.code} value={l.code}>{l.name}{l.ratingsOn ? ' · AI ratings on' : ''}</option>)}
    </select></div>
    <div className="rc-field"><label htmlFor={`${prefix}-city`}>City <em>(optional)</em></label><input id={`${prefix}-city`} className="rc-input" name="city" maxLength={options?.limits.city ?? 80} placeholder="e.g. Austin" /></div>
    <div className="rc-field"><label htmlFor={`${prefix}-type`}>Employment type</label><select id={`${prefix}-type`} name="employmentType" defaultValue="Full-time">{(options?.employmentTypes ?? ['Full-time']).map((x) => <option key={x}>{x}</option>)}</select></div>
    <div className="rc-field"><label htmlFor={`${prefix}-mode`}>Work arrangement</label><select id={`${prefix}-mode`} name="workMode" defaultValue="Hybrid">{(options?.workModes ?? ['Hybrid']).map((x) => <option key={x}>{x}</option>)}</select></div>
    <fieldset className="rc-field"><legend>Pay range <em>(needed to publish)</em></legend><div className="rc-pay-range">
      <label><span className="rc-sr">Minimum pay in dollars</span><input className="rc-input" name="payMin" type="number" min={0} step={1} placeholder="Minimum" /></label><span>to</span>
      <label><span className="rc-sr">Maximum pay in dollars</span><input className="rc-input" name="payMax" type="number" min={0} step={1} placeholder="Maximum" /></label>
    </div></fieldset>
    <div className="rc-field"><label htmlFor={`${prefix}-period`}>Pay period</label><select id={`${prefix}-period`} name="payPeriod" defaultValue="year"><option value="year">Per year</option><option value="hour">Per hour</option></select></div>
    <div className="rc-field"><label htmlFor={`${prefix}-openings`}>Number of openings</label><input id={`${prefix}-openings`} className="rc-input" name="openings" type="number" min={1} step={1} defaultValue={1} required /></div>
  </div>;
}

/** Close (prototype close-job-confirm): what closing does, and why, with no reason pre-chosen. */
export function CloseJobDialog({ jobId, title, reveals, revealsMore, onClose }: { jobId: string; title: string; reveals: number; revealsMore: boolean; onClose: () => void }) {
  const close = useMutation(api.employer.jobs.close);
  const [reason, setReason] = useState<'filled' | 'other' | ''>('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function confirm() {
    if (!reason) { setError('Choose why you’re closing the job.'); return; }
    setBusy(true); setError('');
    try { await close({ jobId, reason }); onClose(); } catch (cause) { setError(jobErrorMessage(cause)); setBusy(false); }
  }
  return <Dialog title={`Close “${title}”?`} id="close-job-heading" onClose={onClose}>
    <p>Closing is how you finish hiring for a role.</p>
    <ul className="rc-ticks">
      <li><span aria-hidden="true">✓</span>Candidates are no longer shown for this job.</li>
      <li><span aria-hidden="true">✓</span>{reveals ? `${revealsMore ? `${countLabel(reveals, true)} reveals` : plural(reveals, 'reveal')} end, and ${reveals === 1 && !revealsMore ? 'that person is' : 'those people are'} told your access ended.` : 'No one has been revealed, so there is nothing to end.'}</li>
      <li><span aria-hidden="true">✓</span>Decisions you recorded stay in your audit log.</li>
      <li><span aria-hidden="true">✓</span>You can reopen it as a draft, but earlier reveals don’t come back.</li>
    </ul>
    <fieldset className="rc-field rc-close-reason"><legend>Why are you closing it?</legend>
      {(['filled', 'other'] as const).map((value) => <label key={value} className="rc-choice"><input type="radio" name="close-reason" value={value} checked={reason === value} onChange={() => setReason(value)} /><span><strong>{CLOSE_REASON_COPY[value][0]}</strong><small>{CLOSE_REASON_COPY[value][1]}</small></span></label>)}
    </fieldset>
    <p className="rc-error" role="alert">{error}</p>
    <div className="rc-dialog-foot"><button type="button" className="rc-btn quiet" onClick={onClose}>Keep open</button><button type="button" className="rc-btn primary" disabled={busy} onClick={() => void confirm()}>Close job</button></div>
  </Dialog>;
}
