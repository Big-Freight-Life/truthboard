'use client';

import { useMutation, useQuery } from 'convex/react';
import { useState, type FormEvent } from 'react';
import { api } from '../../../../convex/_generated/api';
import type { Id } from '../../../../convex/_generated/dataModel';
import { GAPS_EMAIL_HINT, ROLE_NAME, SESSION_LENGTHS, gapText, sessionLengthLabel } from '../../lib/recruiter/account-copy';
import { dateOf } from '../../lib/recruiter/company-copy';
import { settingsErrorMessage } from '../../lib/recruiter/settings-copy';

type CompanyId = Id<'companies'>;

function useFeedback() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true); setError(''); setNotice('');
    try { await action(); setNotice(success); }
    catch (cause) { setError(settingsErrorMessage(cause)); }
    finally { setBusy(false); }
  }
  const lines = (id: string) => <><div id={id} className="rc-error" role="alert">{error}</div><p className="rc-saved" role="status">{notice}</p></>;
  return { busy, run, lines };
}

/**
 * AC1: Settings → Security (prototype accounts.js `securityTab`), Admins only. The server enforces the policy on every
 * request and refuses a policy the saving Admin doesn't meet; this form only shows it.
 */
export function SecurityTab({ companyId }: { companyId: CompanyId }) {
  const view = useQuery(api.employer.security.policy, { companyId });
  if (view === undefined) return <p className="rc-loading" role="status">Loading…</p>;
  // Not keyed by the saved policy: saving must not remount the form and lose its "saved" line.
  return <SecurityForm companyId={companyId} view={view} />;
}

function SecurityForm({ companyId, view }: { companyId: CompanyId; view: NonNullable<ReturnType<typeof useQuery<typeof api.employer.security.policy>>> }) {
  const save = useMutation(api.employer.security.savePolicy);
  const [requireTwoStep, setRequireTwoStep] = useState(view.policy.requireTwoStep);
  const [sessionHours, setSessionHours] = useState(view.policy.sessionHours);
  const [domainOnly, setDomainOnly] = useState(view.policy.domainOnly);
  const { busy, run, lines } = useFeedback();
  const submit = (e: FormEvent) => { e.preventDefault(); void run(() => save({ companyId, requireTwoStep, sessionHours, domainOnly }), 'Security policy saved.'); };
  return <>
    <form className="rc-sheet" onSubmit={submit} aria-labelledby="set-security-heading">
      <h2 id="set-security-heading">Security policy</h2>
      <p className="rc-fine">Applies to everyone on your team from their next request.</p>
      <label className="rc-check"><input type="checkbox" checked={requireTwoStep} onChange={(e) => setRequireTwoStep(e.target.checked)} /> Require two-step verification for everyone who can reveal</label>
      <small className="rc-field-help set-help">Admins and Recruiters. Hiring managers can’t reveal.</small>
      <div className="rc-field"><label htmlFor="set-session">Session length</label>
        <select id="set-session" value={sessionHours} onChange={(e) => setSessionHours(Number(e.target.value))} aria-describedby="set-session-help">{SESSION_LENGTHS.map((h) => <option key={h} value={h}>{sessionLengthLabel(h)}</option>)}</select>
        <small id="set-session-help">After this, people sign in again.</small>
      </div>
      <label className="rc-check"><input type="checkbox" checked={domainOnly} disabled={!view.domainVerified} onChange={(e) => setDomainOnly(e.target.checked)} /> Allow sign-in only with an email at {view.domain ?? 'your verified domain'}</label>
      {!view.domainVerified && <small className="rc-field-help set-help">Verify your domain first.</small>}
      {lines('set-security-error')}
      <div className="rc-row end"><button className="rc-btn primary" type="submit" disabled={busy}>Save policy</button></div>
    </form>
    <section className="rc-sheet" aria-labelledby="set-gaps-heading"><h2 id="set-gaps-heading">Who doesn’t meet it yet</h2>
      {view.gaps.length === 0 ? <p className="rc-fine">Everyone meets the policy.</p> : <>
        <div className="ac-list">{view.gaps.map((g, i) => <div className="ac-row" key={`${g.email}-${i}`}>
          <div><strong>{g.name ?? g.email ?? 'A teammate'}</strong><span>{ROLE_NAME[g.role]} · {g.gaps.map((gap) => gapText(gap, view.domain)).join('; ')}</span></div>
          <span className="rc-badge warn">Not yet</span>
        </div>)}</div>
        <p className="rc-fine">Until they fix it in Your account, they can’t open your company’s jobs or candidates.</p>
      </>}
      <p className="rc-fine" data-testid="gaps-email-hint">{GAPS_EMAIL_HINT}</p>
    </section>
  </>;
}

const EXCLUDED_NOTE = 'Jobs, requirements, team, audit log, results totals and settings.';

/** Downloads the export as a JSON file, in the browser: nothing is stored on the server. */
function download(data: unknown, companyName: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slug = companyName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'company';
  a.href = url;
  a.download = `${slug}-export-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * AC1: Settings → Data (prototype accounts.js `coDataTab`), Admins only: the company export, then self-serve closure.
 * Closing takes effect 14 days after it is scheduled. Scheduling needs an export from the last 30 days; cancelling
 * needs none, and works until the run starts closing jobs. The run itself is the server's (`company.closure`).
 */
export function DataTab({ companyId }: { companyId: CompanyId }) {
  const closure = useQuery(api.employer.companyData.closure, { companyId });
  const exportCompany = useMutation(api.employer.companyData.exportCompany);
  const schedule = useMutation(api.employer.companyData.scheduleClosure);
  const cancel = useMutation(api.employer.companyData.cancelClosure);
  const exporting = useFeedback();
  const closing = useFeedback();
  const [typed, setTyped] = useState('');
  const [summary, setSummary] = useState<{ jobs: number; team: number; audit: number; revealed: number; cut: boolean } | null>(null);
  if (closure === undefined) return <p className="rc-loading" role="status">Loading…</p>;
  const name = closure.companyName || 'your company';
  const runExport = () => void exporting.run(async () => {
    const data = await exportCompany({ companyId });
    setSummary({ jobs: data.jobs.length, team: data.team.length, audit: data.auditLog.length, revealed: data.resultsTotals.revealed, cut: Object.values(data.truncated).some(Boolean) });
    download(data, closure.companyName);
  }, 'Export ready. The file is downloading.');
  const submit = (e: FormEvent) => { e.preventDefault(); void closing.run(() => schedule({ companyId, typedName: typed }), 'Closure scheduled.'); };
  const what = <ul className="ac-ticks">
    <li>Every published job closes, and everyone listed for it is told the role closed.</li>
    <li>Every reveal ends, and revealed candidates are told your access ended.</li>
    <li>Hiring records are kept for 4 years, as the retention policy says. No one at your company can open them.</li>
  </ul>;
  return <>
    <section className="rc-sheet" aria-labelledby="cx-heading">
      <div className="rc-row between"><div><h2 id="cx-heading">Export company data</h2><p className="rc-fine">{EXCLUDED_NOTE}</p></div>
        <button type="button" className="rc-btn" disabled={exporting.busy} onClick={runExport}>Prepare export</button></div>
      {closure.lastExportAt !== null && <p className="rc-fine">Last exported {dateOf(closure.lastExportAt)}{closure.lastExportBy ? ` by ${closure.lastExportBy}` : ''}.</p>}
      {summary && <ul className="ac-ticks" aria-label="In this export">
        <li>{summary.jobs} {summary.jobs === 1 ? 'job' : 'jobs'} with requirements</li>
        <li>{summary.team} {summary.team === 1 ? 'teammate' : 'teammates'}</li>
        <li>{summary.audit} audit log {summary.audit === 1 ? 'entry' : 'entries'}</li>
        <li>Results totals and settings</li>
        <li>{summary.revealed} revealed {summary.revealed === 1 ? 'candidate' : 'candidates'}, each only for the job they were revealed for</li>
        {summary.cut && <li>The export reached its size limit, so it holds the most recent records only.</li>}
      </ul>}
      {exporting.lines('cx-error')}
      <h3 className="ac-sec">Left out, and why</h3>
      <ul className="ac-excl">
        <li><strong>Identity of candidates you haven’t revealed</strong><span>Identity stays hidden until a reveal, and a reveal belongs to one job. A candidate revealed for one job stays masked for every other job.</span></li>
        <li><strong>Candidates’ work samples and excerpts</strong><span>They belong to the candidates, who shared them to be read in Truthboard for one job.</span></li>
        <li><strong>AI ratings per candidate</strong><span>They’re hiring records the operator of this Truthboard keeps for 4 years. Results are included as totals.</span></li>
        <li><strong>Self-identification answers</strong><span>They’re never shown to employers, only counted in audit totals.</span></li>
      </ul>
    </section>
    {closure.status === 'running'
      ? <section className="rc-sheet danger" aria-labelledby="co-close-heading">
          <div className="rc-row between"><h2 id="co-close-heading">Closing your company</h2><span className="rc-badge warn">In progress</span></div>
          <p className="rc-fine">Closing started{closure.startedAt !== null ? ` on ${dateOf(closure.startedAt)}` : ''}, so it can’t be cancelled now.</p>
          {what}
        </section>
      : closure.status === 'scheduled' && closure.effectiveAt !== null
      ? <section className="rc-sheet danger" aria-labelledby="co-close-heading">
          <div className="rc-row between"><h2 id="co-close-heading">Closing on {dateOf(closure.effectiveAt)}</h2><span className="rc-badge warn">Scheduled</span></div>
          <p className="rc-fine">Asked by {closure.requestedBy ?? 'an Admin'}{closure.requestedAt !== null ? ` on ${dateOf(closure.requestedAt)}` : ''}. Cancel any time before then.</p>
          {what}
          {closing.lines('co-close-error')}
          <div className="rc-row end"><button type="button" className="rc-btn primary" disabled={closing.busy} onClick={() => void closing.run(() => cancel({ companyId }), 'Closure cancelled. Nothing changed.')}>Cancel closure</button></div>
        </section>
      : <form className="rc-sheet danger" onSubmit={submit} aria-labelledby="co-close-heading">
          <h2 id="co-close-heading">Close your company account</h2>
          <p className="rc-fine">It takes effect 14 days after you confirm. You can cancel until then.</p>
          {what}
          {closure.lastExportAt === null && <p className="rc-callout warn" role="note">Export your company data first.</p>}
          <div className="rc-field"><label htmlFor="co-close-name">Type <b>{name}</b> to confirm</label>
            <input id="co-close-name" className="rc-input" autoComplete="off" value={typed} disabled={closure.lastExportAt === null} onChange={(e) => setTyped(e.target.value)} /></div>
          {closing.lines('co-close-error')}
          <div className="rc-row end"><button className="rc-btn bad" type="submit" disabled={closing.busy || closure.lastExportAt === null}>Schedule closure</button></div>
        </form>}
  </>;
}
