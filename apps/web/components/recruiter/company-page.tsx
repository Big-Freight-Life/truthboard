'use client';

import { useAction, useMutation, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../../../../convex/_generated/api';
import { RecruiterFrame } from './frame';
import {
  METHOD_LABEL, NOTE_FROM, ROLE_LABEL, STAGE_BADGE, companyErrorCode, companyErrorMessage, companySteps, companyStage, dateOf, jobLabel, nameLocked as isNameLocked, profileFromCompany, runForMessage, setupHint, stageLead, stepIndex, verifiedApproval, type CompanyStage, type InstanceMode, type ProfileValues,
} from '../../lib/recruiter/company-copy';
import { GETTING_STARTED } from '../../lib/workspace/system-copy';
import { WsIcon } from '../workspace/icon';

type Home = FunctionReturnType<typeof api.employer.company.home>;
type AdminHome = Extract<Home, { state: 'admin' }>;
type Company = AdminHome['company'];
type FormOptions = FunctionReturnType<typeof api.employer.company.formOptions>;
type Profile = ProfileValues;

/** Pending, error and success lines for one form, as the candidate settings forms. */
function useFeedback(domain?: string | null) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  /** Runs a server action and shows `success` (if any) when it resolves, or the error's copy when it throws. */
  async function run(action: () => Promise<unknown>, success: string | null) {
    setBusy(true); setError(''); setNotice('');
    try {
      await action();
      if (success) setNotice(success);
    } catch (cause) { setError(companyErrorMessage(cause, domain)); }
    finally { setBusy(false); }
  }
  const lines = (id: string) => <><div id={id} className="rc-error" role="alert">{error}</div><p className="rc-saved" role="status">{notice}</p></>;
  return { busy, run, lines };
}

function Badge({ stage }: { stage: CompanyStage }) {
  const [label, tone] = STAGE_BADGE[stage];
  return <span className={`rc-badge ${tone}`}>{label}</span>;
}

/** "Admin & team" (prototype company.js): company profile, domain verification, review and team. */
export function CompanyPage() {
  const home = useQuery(api.employer.company.home, {});
  if (home === undefined) return <Frame title="Admin & team" lead=""><p className="rc-loading" role="status">Loading…</p></Frame>;
  if (home.state === 'forbidden') return <Frame title="Admin & team" lead=""><section className="rc-sheet"><h2>Recruiter session required</h2><p className="rc-fine">Sign in with a recruiter account to manage your company.</p></section></Frame>;
  if (home.state === 'member') {
    return <Frame title="Admin & team" lead={`You’re on the ${home.companyName} team.`}><section className="rc-sheet"><h2>{home.companyName}</h2><p className="rc-fine">You’re a {ROLE_LABEL[home.role] ?? home.role}. Company details, domain verification and the team are managed by your company’s Admins.</p></section></Frame>;
  }
  const stage = companyStage(home.state === 'admin' ? home.company : null);
  const { mode } = home;
  // E1: only an Admin sees the Settings link; the server refuses Settings to anyone else whatever the link says.
  // Q1: so does the Requests link (prototype `rqNavButton`); the request queue is an Admin page on the server gate.
  const settingsLink = home.state === 'admin' ? <><a className="rc-btn quiet" href="/recruiter/requests">Requests</a><a className="rc-btn" href="/recruiter/settings/roles">Settings</a></> : undefined;
  return <Frame title="Admin & team" lead={stageLead(stage, mode)} actions={settingsLink}>
    <Stepper stage={stage} mode={mode} />
    {home.state === 'none' ? <div className="rc-split"><section className="rc-stack"><Invitations invitations={home.invitations} /><CreateForm canCreate={home.canCreate} blocked={home.blocked} email={home.email} mode={mode} runFor={home.runFor} /></section><aside className="rc-rail">{mode === 'multiple' && <ReviewRail />}</aside></div>
      : <AdminView home={home} stage={stage} />}
  </Frame>;
}

function Frame({ title, lead, actions, children }: { title: string; lead: string; actions?: ReactNode; children: ReactNode }) {
  return <RecruiterFrame title={title} lead={lead} current="company" actions={actions}>{children}</RecruiterFrame>;
}

function Stepper({ stage, mode }: { stage: CompanyStage; mode: InstanceMode }) {
  const steps = companySteps(mode);
  const current = stepIndex(stage, mode);
  const last = steps.length - 1;
  return <ol className="rc-stepper" aria-label="Company setup">{steps.map((label, i) => {
    const done = i < current || (stage === 'approved' && i === last);
    return <li key={label} className={done ? 'done' : i === current ? 'now' : ''} aria-current={!done && i === current ? 'step' : undefined}><span className="tick" aria-hidden="true">{done ? '✓' : i + 1}</span><span>{label}</span>{done && <span className="rc-sr"> (done)</span>}</li>;
  })}</ol>;
}

function Options({ items, placeholder }: { items: readonly (string | { code: string; name: string })[]; placeholder?: string }) {
  return <>{placeholder && <option value="">{placeholder}</option>}{items.map((item) => typeof item === 'string' ? <option key={item} value={item}>{item}</option> : <option key={item.code} value={item.code}>{item.name}</option>)}</>;
}

function ProfileFields({ value, onChange, lockedDomain, lockedName = false, creating }: { value: Profile; onChange: (next: Profile) => void; lockedDomain: boolean; lockedName?: boolean; creating: boolean }) {
  const options = useQuery(api.employer.company.formOptions, {}) as FormOptions | undefined;
  const MAX_COMPANY_FIELD = options?.maxField ?? 80;
  const set = (key: keyof Profile) => (e: { target: { value: string } }) => onChange({ ...value, [key]: e.target.value });
  const prefix = creating ? 'co-new' : 'co';
  return <>
    <div className="rc-field"><label htmlFor={`${prefix}-name`}>Company name</label><input id={`${prefix}-name`} className="rc-input" value={value.name} onChange={set('name')} required readOnly={lockedName} maxLength={MAX_COMPANY_FIELD} autoFocus={creating} /></div>
    <div className="rc-field"><label htmlFor={`${prefix}-domain`}>Company domain</label><input id={`${prefix}-domain`} className="rc-input" value={value.domain} onChange={set('domain')} required readOnly={lockedDomain} placeholder={creating ? 'yourcompany.com' : undefined} autoCapitalize="none" spellCheck={false} aria-describedby={creating ? `${prefix}-domain-help` : undefined} /></div>
    {creating && <small id={`${prefix}-domain-help`} className="rc-field-help">Use the domain in your work email, without https:// or a path.</small>}
    {creating && <div className="rc-field"><label htmlFor={`${prefix}-website`}>Website <em>(optional)</em></label><input id={`${prefix}-website`} className="rc-input" type="url" value={value.website} onChange={set('website')} placeholder="https://yourcompany.com" /></div>}
    <div className="rc-form-grid">
      {!creating && <div className="rc-field"><label htmlFor={`${prefix}-website`}>Website <em>(optional)</em></label><input id={`${prefix}-website`} className="rc-input" type="url" value={value.website} onChange={set('website')} placeholder="https://yourcompany.com" /></div>}
      <div className="rc-field"><label htmlFor={`${prefix}-industry`}>Industry</label><select id={`${prefix}-industry`} value={value.industry} onChange={set('industry')} required><Options items={options?.industries ?? []} placeholder="Select an industry" /></select></div>
      <div className="rc-field"><label htmlFor={`${prefix}-size`}>Company size</label><select id={`${prefix}-size`} value={value.size} onChange={set('size')} required><Options items={options?.sizes ?? []} placeholder="Select company size" /></select></div>
      <div className="rc-field"><label htmlFor={`${prefix}-city`}>Headquarters city</label><input id={`${prefix}-city`} className="rc-input" value={value.city} onChange={set('city')} required maxLength={MAX_COMPANY_FIELD} /></div>
      <div className="rc-field"><label htmlFor={`${prefix}-state`}>State or territory</label><select id={`${prefix}-state`} value={value.state} onChange={set('state')} required><Options items={options?.states ?? []} placeholder="Select a state or territory" /></select></div>
    </div>
  </>;
}

const BLANK: Profile = { name: '', domain: '', website: '', industry: '', size: '', city: '', state: '' };

function CreateForm({ canCreate, blocked, email, mode, runFor }: { canCreate: boolean; blocked: string | null; email: string | null; mode: InstanceMode; runFor: string | null }) {
  const create = useMutation(api.employer.company.create);
  const [value, setValue] = useState<Profile>(() => ({ ...BLANK, domain: email?.split('@')[1] ?? '' }));
  const { busy, run, lines } = useFeedback();
  const submit = (e: FormEvent) => { e.preventDefault(); void run(() => create(value), 'Company created. Verify your domain next.'); };
  return <form className="rc-sheet" aria-labelledby="create-heading" onSubmit={submit}>
    <h2 id="create-heading">Create your company</h2><p className="rc-fine">Add the basic company details. Domain control is verified in the next step. {setupHint(mode)}</p>
    {!canCreate && <p className="rc-callout warn" role="note">{runFor && blocked === 'instance_has_company' ? runForMessage(runFor) : companyErrorMessage(blocked ?? 'work_email_required')}</p>}
    <ProfileFields value={value} onChange={setValue} lockedDomain={false} creating />
    {lines('company-error')}
    <div className="rc-row end"><button className="rc-btn primary" type="submit" disabled={busy || !canCreate}>Create company</button></div>
  </form>;
}

function Invitations({ invitations }: { invitations: Extract<Home, { state: 'none' }>['invitations'] }) {
  const accept = useMutation(api.employer.company.acceptInvitation);
  const { busy, run, lines } = useFeedback();
  if (!invitations.length) return null;
  return <section className="rc-sheet" aria-labelledby="invites-heading">
    <h2 id="invites-heading">Invitations</h2><p className="rc-fine">Join a company that invited your work email.</p>
    <div className="rc-co-list">{invitations.map((inv) => <div className="rc-co-row" key={inv.id}><div><strong>{inv.companyName}</strong><span>{ROLE_LABEL[inv.role] ?? inv.role} · Invited {dateOf(inv.createdAt)}</span></div><button className="rc-btn small" disabled={busy} onClick={() => void run(() => accept({ invitationId: inv.id }).catch((cause: unknown) => { throw companyErrorCode(cause) === 'job_required' ? new Error('invitation_jobs_closed') : cause; }), 'Invitation accepted.')}>Accept invitation</button></div>)}</div>
    {lines('invites-error')}
  </section>;
}

function AdminView({ home, stage }: { home: AdminHome; stage: CompanyStage }) {
  const { company } = home;
  const lastNote = [...company.reviewHistory].reverse().find((n) => n.from === 'operator');
  return <div className="rc-split">
    <section className="rc-stack">
      <GettingStarted steps={home.gettingStarted.steps} dismissed={home.gettingStarted.dismissed} />
      <ProfileForm company={company} stage={stage} />
      {company.verified ? <VerifiedCard company={company} mode={home.mode} /> : <VerifyCard company={company} />}
      {company.verified && stage === 'unverified' && home.mode === 'multiple' && <SubmitCard company={company} />}
      {stage === 'unreviewed' && <section className="rc-sheet"><div className="rc-row between"><h2>In review</h2><Badge stage={stage} /></div><p className="rc-fine">Submitted {company.submittedAt ? dateOf(company.submittedAt) : ''}. The operator will notify your team when the review is complete. You can draft jobs while you wait.</p></section>}
      {stage === 'needs-info' && <ReplyForm company={company} note={lastNote?.text ?? null} />}
      {(stage === 'rejected' || stage === 'suspended') && <section className="rc-sheet"><div className="rc-row between"><h2>{stage === 'rejected' ? 'Not approved' : 'Suspended'}</h2><Badge stage={stage} /></div><p className="rc-callout warn">{lastNote?.text || 'No note was left.'}</p><p className="rc-fine">{stage === 'suspended' ? 'Reveals made earlier stay logged. New reveals are paused.' : 'You can still draft jobs.'}</p></section>}
      {company.reviewHistory.length > 0 && <section className="rc-sheet" aria-labelledby="history-heading"><h2 id="history-heading">Review history</h2><ol className="rc-timeline">{company.reviewHistory.map((n, i) => <li className="rc-tl" key={i}><span className="rc-tl-ico" aria-hidden="true">{n.from === 'company' ? '✓' : 'i'}</span><div><h3>{n.action}</h3>{n.text && <p>{n.text}</p>}<p className="rc-fine">{NOTE_FROM[n.from] ?? 'Company'}</p></div><time dateTime={new Date(n.at).toISOString()}>{dateOf(n.at)}</time></li>)}</ol></section>}
    </section>
    <aside className="rc-rail"><Team home={home} />{home.mode === 'multiple' && <ReviewRail />}</aside>
  </div>;
}

/**
 * (WS1) Getting started (prototype system.js `gsChecklist`): the Admin's setup steps, read from the company on the server.
 * Hidden once every step is done, or when this Admin dismisses it (saved for them; Undo brings it back).
 */
function GettingStarted({ steps, dismissed }: { steps: AdminHome['gettingStarted']['steps']; dismissed: boolean }) {
  const save = useMutation(api.workspace.shell.setGettingStarted);
  const [undo, setUndo] = useState(false);
  const { busy, run, lines } = useFeedback();
  const done = steps.filter((step) => step.done).length;
  if (dismissed) {
    if (!undo) return null;
    return <p className="rc-saved gs-undo" role="status">Checklist hidden. <button className="rc-btn small quiet" type="button" disabled={busy} onClick={() => void run(() => save({ dismissed: false }), null).then(() => setUndo(false))}>Undo</button></p>;
  }
  if (done === steps.length) return null;
  return <section className="rc-sheet gs" aria-label="Getting started">
    <div className="rc-row between"><div><h2>Getting started</h2><p className="rc-fine">{done} of {steps.length} done</p></div><button className="rc-btn small quiet" type="button" disabled={busy} onClick={() => void run(() => save({ dismissed: true }), null).then(() => setUndo(true))}>Dismiss</button></div>
    <div className="gs-bar" role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done}><span style={{ width: `${Math.round((done / steps.length) * 100)}%` }} /></div>
    <ol className="gs-steps">{steps.map((step) => {
      const copy = GETTING_STARTED[step.id];
      return <li key={step.id} className={step.done ? 'done' : undefined}><a href={copy.href} data-step={step.id}><span className="tick">{step.done && <WsIcon name="check" />}</span><span>{copy.label}</span>{step.done ? <span className="rc-sr">(done)</span> : <WsIcon name="arrow" className="gs-go" />}</a></li>;
    })}</ol>
    {lines('gs-error')}
  </section>;
}

function ProfileForm({ company, stage }: { company: Company; stage: CompanyStage }) {
  const update = useMutation(api.employer.company.updateProfile);
  const [value, setValue] = useState<Profile>(() => profileFromCompany(company));
  const nameLocked = isNameLocked(company.status);
  const { busy, run, lines } = useFeedback();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const changedDomain = value.domain.trim().toLowerCase() !== (company.domain ?? '');
    void run(() => update({ companyId: company.id, ...value }), changedDomain ? 'Profile saved. Verify the new domain next.' : 'Company profile saved.');
  };
  return <form className="rc-sheet" aria-labelledby="profile-heading" onSubmit={submit}>
    <div className="rc-row between"><div><h2 id="profile-heading">Company profile</h2><p className="rc-fine">These details help candidates and reviewers understand the employer.</p></div><Badge stage={stage} /></div>
    <ProfileFields value={value} onChange={setValue} lockedDomain={company.verified} lockedName={nameLocked} creating={false} />
    <p className="rc-fine">{company.verified ? 'A verified domain is locked. Contact support to change it.' : 'Changing the domain requires a new verification check.'}{nameLocked && ' The name of an approved company is locked. Contact support to rename it.'}</p>
    {lines('company-profile-error')}
    <div className="rc-row end"><button className="rc-btn" type="submit" disabled={busy}>Save profile</button></div>
  </form>;
}

function VerifiedCard({ company, mode }: { company: Company; mode: InstanceMode }) {
  const v = company.verification as { method: string | null; verifiedAt: number | null };
  const method = METHOD_LABEL[v.method ?? 'dns_txt'] ?? 'DNS TXT';
  const when = v.verifiedAt ? dateOf(v.verifiedAt) : '';
  return <section className="rc-sheet" aria-labelledby="verified-heading">
    <div className="rc-row between"><h2 id="verified-heading">Domain verified</h2><span className="rc-badge ok">✓ Verified {when}</span></div>
    <p className="rc-fine">{method} confirmed control of <strong>{company.domain}</strong>. {verifiedApproval(mode)}</p>
    <details><summary>Verification details</summary><dl className="rc-kv"><dt>Domain</dt><dd>{company.domain}</dd><dt>Method</dt><dd>{method}</dd><dt>Verified</dt><dd>{when}</dd></dl></details>
  </section>;
}

function VerifyCard({ company }: { company: Company }) {
  const check = useAction(api.employer.domainCheck.checkDomain);
  const v = company.verification as { host: string | null; token: string | null };
  const { busy, run, lines } = useFeedback();
  const [missed, setMissed] = useState(false);
  const [copied, setCopied] = useState('');
  const copy = () => { void navigator.clipboard?.writeText(v.token ?? '').then(() => setCopied('Copied.'), () => setCopied('Copy isn’t available here. Select the value and copy it.')); };
  // A released claim (another company verified the domain) leaves no domain to verify: the review history says why.
  if (!company.domain) return <section className="rc-sheet" aria-labelledby="verify-heading"><h2 id="verify-heading">Verify your domain</h2><p className="rc-callout warn">This company has no domain to verify. Another company verified control of the domain it claimed. Contact support if that domain is yours.</p></section>;
  return <section className="rc-sheet" aria-labelledby="verify-heading">
    <h2 id="verify-heading">Verify your domain</h2><p className="rc-fine">Add this TXT record to your DNS, then check to confirm you control the domain.</p>
    <dl className="rc-kv"><dt>Host</dt><dd><code>{v.host}</code></dd><dt>Type</dt><dd>TXT</dd><dt>Value</dt><dd><code>{v.token}</code> <button type="button" className="rc-btn quiet small" onClick={copy}>Copy</button><span className="rc-sr" role="status">{copied}</span></dd></dl>
    <details><summary>Can’t edit DNS?</summary><p className="rc-fine">Serve the value as the first line of <code>https://{company.domain}/.well-known/truthboard-verify.txt</code> instead.</p></details>
    {lines('verify-error')}
    <div className="rc-row end"><button type="button" className="rc-btn primary" disabled={busy} onClick={() => { setMissed(false); void run(async () => { const result = await check({ companyId: company.id }); if (!result.verified) setMissed(true); }, null); }}>Check now</button></div>
    {missed && <p className="rc-fine" role="status">We couldn’t find the record yet. DNS changes can take a while to appear. Try again in a few minutes.</p>}
  </section>;
}

function SubmitCard({ company }: { company: Company }) {
  const submit = useMutation(api.employer.company.submitForReview);
  const { busy, run, lines } = useFeedback();
  return <section className="rc-sheet" aria-labelledby="submit-heading">
    <h2 id="submit-heading">Submit for review</h2><p className="rc-fine">An operator checks that the company is real before your first reveal. Reviewers look for at least one published job.</p>
    {!company.hasPublishedJob && <p className="rc-callout warn">Publish a job first.</p>}
    {lines('submit-error')}
    <div className="rc-row end"><button type="button" className="rc-btn primary" disabled={busy || !company.hasPublishedJob} onClick={() => void run(() => submit({ companyId: company.id }), 'Submitted. The outcome appears on this page.')}>Submit for review</button></div>
  </section>;
}

function ReplyForm({ company, note }: { company: Company; note: string | null }) {
  const MAX_REVIEW_REPLY = useQuery(api.employer.company.formOptions, {})?.maxReply ?? 2000;
  const reply = useMutation(api.employer.company.replyToReviewer);
  const [text, setText] = useState('');
  const { busy, run, lines } = useFeedback();
  return <form className="rc-sheet" aria-labelledby="reply-heading" onSubmit={(e) => { e.preventDefault(); void run(() => reply({ companyId: company.id, text }), 'Reply sent. Your company review is back in progress.'); }}>
    <div className="rc-row between"><h2 id="reply-heading">The reviewer needs more information</h2><Badge stage="needs-info" /></div>
    {note && <p className="rc-callout warn">{note}</p>}
    <div className="rc-field"><label htmlFor="co-reply">Your reply</label><textarea id="co-reply" className="rc-input" rows={3} required maxLength={MAX_REVIEW_REPLY} value={text} onChange={(e) => setText(e.target.value)} /></div>
    <p className="rc-fine">Your reply will be added to the company review.</p>
    {lines('reply-error')}
    <div className="rc-row end"><button className="rc-btn primary" type="submit" disabled={busy}>Send reply</button></div>
  </form>;
}

function ReviewRail() {
  return <div className="rc-rail-card"><h3>Company review</h3><ul className="rc-ticks">{['Business registration and domain ownership.', 'Consistency between the company and its work email domain.', 'An active job posting.', 'Account integrity and trust signals.'].map((t) => <li key={t}><span aria-hidden="true">✓</span>{t}</li>)}</ul><p className="rc-fine">Domain verification confirms control of the domain. Company approval is a separate review.</p></div>;
}

function Team({ home }: { home: AdminHome }) {
  const { company, team, jobs } = home;
  const cancel = useMutation(api.employer.company.cancelInvitation);
  const remove = useMutation(api.employer.company.removeMember);
  const { busy, run, lines } = useFeedback();
  const [inviting, setInviting] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const access = (role: string, jobIds: readonly string[]) => role !== 'hiring_manager' ? 'All jobs' : jobIds.map((id) => jobLabel(id, jobs)).join(', ') || 'No jobs';
  return <section className="rc-rail-card rc-team" aria-labelledby="team-heading">
    <div className="rc-row between"><div><h2 id="team-heading">Team</h2><p className="rc-fine">Manage team roles and job access. Invite colleagues to review evidence with your organization.</p></div><button ref={trigger} type="button" className="rc-btn" onClick={() => setInviting(true)} disabled={!company.verified} aria-describedby={company.verified ? undefined : 'team-verify-first'}>+ Invite teammate</button></div>
    {!company.verified && <p id="team-verify-first" className="rc-fine">Verify your domain to invite teammates.</p>}
    <div className="rc-co-list">
      {team.members.map((m) => <article className="rc-member" key={m.id}><div className="rc-co-row"><div><strong>{m.email ?? 'No email'}{m.you ? ' (you)' : ''}</strong></div><span className="rc-badge">{ROLE_LABEL[m.role] ?? m.role}</span>{!m.you && <button type="button" className="rc-btn quiet small" disabled={busy} aria-label={`Remove ${m.email ?? 'member'}`} onClick={() => void run(() => remove({ companyId: company.id, membershipId: m.id }), 'Removed from the team.')}>Remove</button>}</div><p className="rc-fine rc-scope">{ROLE_LABEL[m.role] ?? m.role} · {access(m.role, m.jobIds)} · Active</p></article>)}
      {team.invitations.map((inv) => <article className="rc-member" key={inv.id}><div className="rc-co-row"><div><strong>{inv.email}</strong></div><span className="rc-badge live">Invited</span><button type="button" className="rc-btn quiet small" disabled={busy} aria-label={`Cancel invite for ${inv.email}`} onClick={() => void run(() => cancel({ companyId: company.id, invitationId: inv.id }), 'Invite cancelled.')}>Cancel invite</button></div><p className="rc-fine rc-scope">{ROLE_LABEL[inv.role] ?? inv.role} · {access(inv.role, inv.jobIds)} · Pending acceptance</p></article>)}
    </div>
    {lines('team-error')}
    {inviting && <InviteDialog company={company} jobs={jobs} onClose={() => { setInviting(false); trigger.current?.focus(); }} />}
  </section>;
}

function InviteDialog({ company, jobs, onClose }: { company: Company; jobs: AdminHome['jobs']; onClose: () => void }) {
  const invite = useMutation(api.employer.company.invite);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'recruiter' | 'hiring_manager' | 'admin'>('recruiter');
  const [jobIds, setJobIds] = useState<string[]>([]);
  const { busy, run, lines } = useFeedback(company.domain);
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && dialog.current) {
        const focusable = [...dialog.current.querySelectorAll<HTMLElement>('input:not([disabled]),select,textarea,button:not([disabled])')];
        const first = focusable[0], last = focusable.at(-1);
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  const scoped = role === 'hiring_manager';
  const toggle = (id: string) => setJobIds((ids) => ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => { await invite({ companyId: company.id, email, role, jobIds: scoped ? jobIds : [] }); onClose(); }, 'Invitation sent.');
  };
  return <div className="rc-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div ref={dialog} className="rc-dialog" role="dialog" aria-modal="true" aria-labelledby="invite-heading">
      <div className="rc-dialog-head"><h2 id="invite-heading">Invite a teammate</h2><button type="button" className="rc-btn quiet small" aria-label="Close" onClick={onClose}>×</button></div>
      <p className="rc-fine">Invite a colleague with a work email at {company.domain}. Choose their role and the jobs they can access.</p>
      <form onSubmit={submit}>
        <div className="rc-field"><label htmlFor="invite-email">Work email</label><input id="invite-email" className="rc-input" type="email" required autoFocus placeholder={`name@${company.domain}`} value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div className="rc-field"><label htmlFor="invite-role">Role</label><select id="invite-role" value={role} onChange={(e) => setRole(e.target.value as typeof role)} aria-describedby="invite-role-help"><option value="recruiter">Recruiter</option><option value="hiring_manager">Hiring manager</option><option value="admin">Admin</option></select><small id="invite-role-help">Hiring managers read candidates shared with them, comment and compare. They can’t reveal identity.</small></div>
        <fieldset className="rc-field rc-jobs"><legend>Job access</legend>
          {!scoped && <p className="rc-fine">Admins and recruiters see every job.</p>}
          <label className="rc-check"><input type="checkbox" checked={!scoped} disabled readOnly /> All current and future jobs</label>
          {jobs.map((job) => <label className="rc-check" key={job.id}><input type="checkbox" name="jobIds" value={job.id} checked={!scoped || jobIds.includes(job.id)} disabled={!scoped} onChange={() => toggle(job.id)} /> {jobLabel(job.id, jobs)}{job.status === 'draft' ? ' (draft)' : ''}</label>)}
          {scoped && !jobs.length && <p className="rc-fine">Create a job before inviting a hiring manager.</p>}
        </fieldset>
        {lines('invite-error')}
        <div className="rc-dialog-foot"><button type="button" className="rc-btn quiet" onClick={onClose}>Cancel</button><button className="rc-btn primary" type="submit" disabled={busy}>Send invitation</button></div>
      </form>
    </div>
  </div>;
}
