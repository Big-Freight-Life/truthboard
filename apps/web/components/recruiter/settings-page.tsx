'use client';

import { TEMPLATE_KINDS, TEMPLATES, LOCKED_LABEL, SUBJECT_MAX, INTRO_MAX, TIME_ZONES, CANDIDATE_UPDATE_WORDING, composeEmail, type TemplateKind } from '@truthboard/core';
import { useMutation, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import Link from 'next/link';
import { useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../../../../convex/_generated/api';
import type { Id } from '../../../../convex/_generated/dataModel';
import { REVEALS_INCLUDED_LINE } from '../../lib/employers/reveal-limit-copy';
import { dateOf } from '../../lib/recruiter/company-copy';
import {
  PREVIEW_JOB, PREVIEW_LINK, RIGHT_LABEL, RIGHT_VALUE, SETTINGS_TABS, TEMPLATE_NAME, auditActor, auditHeadline, auditNote, roleLabel, settingsErrorMessage, settingsTabTitle, type SettingsTab,
} from '../../lib/recruiter/settings-copy';
import { RecruiterFrame } from './frame';
import { DataTab, SecurityTab } from './settings-security';

type Home = FunctionReturnType<typeof api.employer.settings.home>;
type Settings = Extract<Home, { state: 'admin' }>['settings'];
type CompanyId = Id<'companies'>;

/** Pending, error and success lines for one form, as the company page. */
function useFeedback() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function run(action: () => Promise<unknown>, success: string, typed?: { subject: string; intro: string }) {
    setBusy(true); setError(''); setNotice('');
    try { await action(); setNotice(success); }
    catch (cause) { setError(settingsErrorMessage(cause, typed)); }
    finally { setBusy(false); }
  }
  const lines = (id: string) => <><div id={id} className="rc-error" role="alert">{error}</div><p className="rc-saved" role="status">{notice}</p></>;
  return { busy, run, lines, setNotice };
}

/**
 * Company settings (prototype settings.js), Admins only. The server refuses everyone else: the Workspace gate shows
 * Access denied before this renders, and every query and save here is authorized again in convex/authz.
 */
export function SettingsPage({ tab }: { tab: SettingsTab }) {
  const home = useQuery(api.employer.settings.home, {});
  const back = <Link className="rc-btn" href="/recruiter/company">Back to Admin</Link>;
  const frame = (lead: string, body: ReactNode) => <RecruiterFrame title="Settings" lead={lead} current="company" actions={back}>{body}</RecruiterFrame>;
  if (home === undefined) return frame('', <p className="rc-loading" role="status">Loading…</p>);
  if (home.state !== 'admin') return frame('Company settings are managed by Admins.', <section className="rc-sheet"><h2>Only Admins can open Settings.</h2><p className="rc-fine">Ask an Admin on your team to make a change.</p></section>);
  const { settings } = home;
  return frame('Roles, approvals, messages and defaults for your company.', <div className="rc-settings">
    <nav className="rc-subnav" aria-label="Company settings">{SETTINGS_TABS.map(([id, label]) => <Link key={id} href={`/recruiter/settings/${id}`} aria-current={tab === id ? 'page' : undefined}>{label}</Link>)}</nav>
    <section className="rc-settings-body rc-stack" aria-label={settingsTabTitle(tab)}>
      {tab === 'roles' && <RolesTab companyId={settings.companyId} />}
      {tab === 'approvals' && <ApprovalsTab settings={settings} />}
      {tab === 'security' && <SecurityTab companyId={settings.companyId} />}
      {tab === 'templates' && <TemplatesTab settings={settings} />}
      {tab === 'defaults' && <DefaultsTab settings={settings} />}
      {tab === 'audit' && <AuditTab companyId={settings.companyId} />}
      {tab === 'data' && <DataTab companyId={settings.companyId} />}
    </section>
  </div>);
}

/* ---------- roles and permissions (read-only) ---------- */

function RolesTab({ companyId }: { companyId: CompanyId }) {
  const matrix = useQuery(api.employer.settings.rolesMatrix, { companyId });
  return <div className="rc-sheet"><h2>Roles and permissions</h2><p className="rc-fine">Read-only. Change someone’s role from Admin.</p>
    {matrix === undefined ? <p className="rc-loading" role="status">Loading…</p> : <div className="set-matrix-wrap"><table className="set-matrix">
      <caption className="rc-sr">What each role can do</caption>
      <thead><tr><th scope="col">Can</th>{matrix.roles.map((role) => <th scope="col" key={role}>{roleLabel(role)}</th>)}</tr></thead>
      <tbody>{matrix.rows.map((row) => <tr key={row.right}><th scope="row">{RIGHT_LABEL[row.right] ?? row.right}</th>{matrix.roles.map((role) => {
        const [label, tone] = RIGHT_VALUE[row.values[role]] ?? RIGHT_VALUE.no!;
        return <td key={role}><span className={`set-${tone}`}>{label}</span></td>;
      })}</tr>)}</tbody>
    </table></div>}
    <p className="rc-fine">Reveals also need an approved company, an open job and a reveal left today.</p>
  </div>;
}

/* ---------- approvals ---------- */

function ApprovalsTab({ settings }: { settings: Settings }) {
  const save = useMutation(api.employer.settings.saveApprovals);
  const { approvals } = settings;
  const current = approvals.approver.kind === 'named' && approvals.approver.active ? approvals.approver.membershipId : 'any';
  const [approver, setApprover] = useState<string>(current);
  const [secondOk, setSecondOk] = useState(approvals.secondOk);
  const { busy, run, lines } = useFeedback();
  const submit = (e: FormEvent) => { e.preventDefault(); void run(() => save({ companyId: settings.companyId, approver, secondOk }), 'Approvals saved.'); };
  const left = approvals.approver.kind === 'named' && !approvals.approver.active;
  return <form className="rc-sheet" onSubmit={submit} aria-labelledby="set-approvals-heading">
    <h2 id="set-approvals-heading">Approvals</h2>
    {left && <p className="rc-callout warn" role="note">{approvals.approver.kind === 'named' && approvals.approver.email ? `${approvals.approver.email} is no longer an active Admin, so any Admin approves job requests.` : 'The named Admin left, so any Admin approves job requests.'}</p>}
    <div className="rc-field"><label htmlFor="set-approver">Job requests are approved by</label>
      <select id="set-approver" value={approver} onChange={(e) => setApprover(e.target.value)}>
        <option value="any">Any Admin</option>
        {approvals.admins.map((admin) => <option key={admin.membershipId} value={admin.membershipId}>{admin.email ?? (admin.you ? 'You' : 'An Admin')}</option>)}
      </select>
    </div>
    <label className="rc-check"><input type="checkbox" checked={secondOk} onChange={(e) => setSecondOk(e.target.checked)} /> Require a second teammate’s OK before a reveal</label>
    <small className="rc-field-help set-help">Identity stays hidden until a different Admin or Recruiter on the job approves.</small>
    {lines('set-approvals-error')}
    <div className="rc-row end"><button className="rc-btn primary" type="submit" disabled={busy}>Save approvals</button></div>
  </form>;
}

/* ---------- notification templates ---------- */

const paragraphs = (text: string) => text.split(/\n{2,}/).map((p, i) => <p key={i}>{p.split('\n').flatMap((line, j) => j ? [<br key={`b${j}`} />, line] : [line])}</p>);

function Preview({ kind, companyName, subject, intro }: { kind: TemplateKind; companyName: string; subject: string; intro: string }) {
  const [heading, line] = CANDIDATE_UPDATE_WORDING.talk;
  const email = composeEmail(kind, { job: PREVIEW_JOB, company: companyName || 'Your company', link: PREVIEW_LINK, update: `${heading}. ${line}` }, { subject, intro });
  return <div id="set-preview" className="set-pv">
    <p className="set-pv-subject"><span>Subject</span>{email.subject}</p>
    <div className="set-pv-body">{paragraphs(email.intro)}{email.locked.map((p, i) => <div className="set-pv-locked" key={i}><span aria-hidden="true">🔒</span><div>{paragraphs(p)}</div></div>)}</div>
  </div>;
}

function TemplatesTab({ settings }: { settings: Settings }) {
  const [kind, setKind] = useState<TemplateKind>('invite');
  return <>
    <div className="rc-tabs" role="group" aria-label="Template">{TEMPLATE_KINDS.map((k) => <button key={k} type="button" aria-pressed={k === kind} onClick={() => setKind(k)}>{TEMPLATE_NAME(k)}</button>)}</div>
    <TemplateForm key={kind} kind={kind} settings={settings} />
  </>;
}

function TemplateForm({ kind, settings }: { kind: TemplateKind; settings: Settings }) {
  const saveTemplate = useMutation(api.employer.settings.saveTemplate);
  const resetTemplate = useMutation(api.employer.settings.resetTemplate);
  const current = settings.templates[kind];
  const [subject, setSubject] = useState(current.subject);
  const [intro, setIntro] = useState(current.intro);
  const { busy, run, lines } = useFeedback();
  const submit = (e: FormEvent) => { e.preventDefault(); void run(() => saveTemplate({ companyId: settings.companyId, kind, subject, intro }), 'Template saved.', { subject, intro }); };
  return <>
    <form className="rc-sheet" onSubmit={submit} aria-labelledby="set-tpl-heading">
      <h2 id="set-tpl-heading">{TEMPLATE_NAME(kind)}</h2>
      <div className="rc-field"><label htmlFor="set-subject">Subject</label><input id="set-subject" className="rc-input" value={subject} maxLength={SUBJECT_MAX} required onChange={(e) => setSubject(e.target.value)} /></div>
      <div className="rc-field"><label htmlFor="set-intro">Intro</label><textarea id="set-intro" className="rc-input" rows={5} value={intro} maxLength={INTRO_MAX} required onChange={(e) => setIntro(e.target.value)} aria-describedby="set-intro-help" /><small id="set-intro-help">Use {'{job}'} and {'{company}'} to fill in the job and your company.</small></div>
      <div className="rc-field"><span className="set-field-label">Required lines</span><ul className="set-locked">{TEMPLATES[kind].locked.map((line) => <li key={line}><span aria-hidden="true">🔒</span><span>{LOCKED_LABEL[line as keyof typeof LOCKED_LABEL] ?? line}</span></li>)}</ul></div>
      {lines('set-tpl-error')}
      <div className="rc-row end">
        {current.saved && <button type="button" className="rc-btn" disabled={busy} onClick={() => void run(async () => { await resetTemplate({ companyId: settings.companyId, kind }); setSubject(TEMPLATES[kind].subject); setIntro(TEMPLATES[kind].intro); }, 'Default restored.')}>Restore default</button>}
        <button className="rc-btn primary" type="submit" disabled={busy}>Save template</button>
      </div>
    </form>
    <div className="rc-sheet"><h2>Preview</h2><Preview kind={kind} companyName={settings.companyName} subject={subject} intro={intro} /></div>
  </>;
}

/* ---------- company defaults ---------- */

function DefaultsTab({ settings }: { settings: Settings }) {
  const save = useMutation(api.employer.settings.saveDefaults);
  const [minSamples, setMinSamples] = useState(settings.defaults.minSamples);
  const [timeZone, setTimeZone] = useState(settings.defaults.timeZone);
  const { busy, run, lines } = useFeedback();
  const submit = (e: FormEvent) => { e.preventDefault(); void run(() => save({ companyId: settings.companyId, minSamples, timeZone }), 'Defaults saved.'); };
  return <form className="rc-sheet" onSubmit={submit} aria-labelledby="set-defaults-heading">
    <h2 id="set-defaults-heading">Company defaults</h2>
    <div className="rc-field"><label htmlFor="set-min">Samples needed for enough evidence</label>
      <select id="set-min" value={minSamples} onChange={(e) => setMinSamples(Number(e.target.value))} aria-describedby="set-min-help">{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n} {n === 1 ? 'sample' : 'samples'}</option>)}</select>
      <small id="set-min-help">Applies to new jobs. Each job can still change it.</small>
    </div>
    <div className="rc-field"><span className="set-field-label">Reveals</span><p className="set-readonly">{REVEALS_INCLUDED_LINE}</p></div>
    <div className="rc-field"><label htmlFor="set-tz">Time zone</label>
      <select id="set-tz" value={timeZone} onChange={(e) => setTimeZone(e.target.value)}>{TIME_ZONES.map(([zone, label]) => <option key={zone} value={zone}>{label}</option>)}</select>
    </div>
    {lines('set-defaults-error')}
    <div className="rc-row end"><button className="rc-btn primary" type="submit" disabled={busy}>Save defaults</button></div>
  </form>;
}

/* ---------- audit log ---------- */

const AREA_ICON: Readonly<Record<string, string>> = { team: '👤', company: '🏢', approvals: '✓', templates: '✉', defaults: '⚙', security: '🔒', account: '👤', data: '⇩' };

function AuditTab({ companyId }: { companyId: CompanyId }) {
  const entries = useQuery(api.employer.settings.audit, { companyId });
  return <div className="rc-sheet"><h2>Audit log</h2>
    {entries === undefined ? <p className="rc-loading" role="status">Loading…</p>
      : entries.length === 0 ? <p className="rc-fine">No changes yet.</p>
      : <ol className="rc-timeline">{entries.map((entry) => {
        const note = auditNote(entry);
        return <li className="rc-tl" key={entry.id}><span className="rc-tl-ico" aria-hidden="true">{AREA_ICON[entry.area] ?? '✓'}</span><div><h3>{auditHeadline(entry)}</h3><p>{auditActor(entry.actor)}{note ? ` · ${note}` : ''}</p></div><time dateTime={new Date(entry.at).toISOString()}>{dateOf(entry.at)}</time></li>;
      })}</ol>}
  </div>;
}
