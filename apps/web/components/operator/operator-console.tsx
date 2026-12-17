'use client';

import { useMutation, useQuery } from 'convex/react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../../convex/_generated/api';
import type { Id } from '../../../../convex/_generated/dataModel';
import { STATUS_FILTERS, STATUS_LABEL, jobsLeftOpenText, type CompanyStatus } from '../../lib/operator/companies-copy';
import { operatorErrorMessage } from '../../lib/operator/error-code';
import { notUsedText } from '../../lib/operator/instance-copy';
import { OperatorHeader } from './operator-header';

type CompanyRow = {
  id: Id<'companies'>;
  name: string;
  website?: string;
  domainVerified: boolean;
  status: CompanyStatus;
  revealQuota: number;
  /** AC1 follow-up: a closed company's published jobs its closure couldn't close; null for any other company. */
  jobsLeftOpen?: number | null;
};

type CompanyView = {
  company: CompanyRow;
  jobs: Array<{ id: Id<'jobs'>; status: string }>;
  memberships: { active: { admin: number; recruiter: number; viewer: number }; removed: number };
};

/**
 * The Companies page. A single-company instance has no company review queue (instance.js `instNotUsedPage`): a short
 * page says so rather than "Access denied", since the operator has the role and the page is off by an instance setting.
 */
export function OperatorConsole() {
  const instance = useQuery(api.instance.settings.instance, {});
  if (instance === undefined) return <main className="operator-page"><OperatorHeader current="companies" /><div className="operator-content"><p role="status">Loading…</p></div></main>;
  if (instance.mode === 'single') {
    return <main className="operator-page"><OperatorHeader current="companies" /><div className="operator-content">
      <div className="operator-title-row"><div><p className="operator-eyebrow">COMPANY OPERATIONS</p><h1>Company review</h1><p className="operator-subtitle">Not used on a single-company instance.</p></div></div>
      <section className="operator-sheet"><p>{notUsedText(instance.runFor?.name ?? null)}</p><a className="operator-button" href="/operator/instance">Open instance settings</a></section>
    </div></main>;
  }
  return <CompanyReview />;
}

function CompanyReview() {
  const [filter, setFilter] = useState<CompanyRow['status']>('unreviewed');
  const [companies, setCompanies] = useState<CompanyRow[]>([]);
  const [selected, setSelected] = useState<Id<'companies'> | null>(null);
  const [detail, setDetail] = useState<CompanyView | null>(null);
  const [reason, setReason] = useState('');
  const [toCompany, setToCompany] = useState('');
  const [quota, setQuota] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const readQueue = useMutation(api.authz.operatorCompanies.queue);
  const readCompany = useMutation(api.authz.operatorCompanies.view);
  const review = useMutation(api.authz.operatorCompanies.review);
  const setQuotaMutation = useMutation(api.authz.operatorCompanies.setQuota);
  const suspend = useMutation(api.authz.operatorCompanies.suspend);
  const reinstate = useMutation(api.authz.operatorCompanies.reinstate);
  const closeJobLeftOpen = useMutation(api.authz.operatorCompanies.closeJobLeftOpen);

  const loadQueue = useCallback(async (status: CompanyRow['status']) => {
    setError('');
    try {
      const rows = await readQueue({ status });
      setCompanies(rows as CompanyRow[]);
      // Functional updates keep `selected` out of the dependencies: every queue read is audited, so selecting a
      // company must not re-run this effect.
      setSelected((current) => rows.some((row) => row.id === current) ? current : null);
      setDetail((current) => current && rows.some((row) => row.id === current.company.id) ? current : null);
    } catch (cause) {
      setError(operatorErrorMessage(cause));
      setCompanies([]);
      setDetail(null);
    }
  }, [readQueue]);

  useEffect(() => { void loadQueue(filter); }, [filter, loadQueue]);

  async function openCompany(companyId: Id<'companies'>) {
    setSelected(companyId);
    setDetail(null);
    setError('');
    try {
      const view = await readCompany({ companyId });
      setDetail(view as CompanyView);
      setQuota(String(view.company.revealQuota));
    } catch (cause) {
      setError(operatorErrorMessage(cause));
    }
  }

  async function runAction(action: () => Promise<unknown>, message: string) {
    if (!selected) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      setNotice(message);
      setReason('');
      setToCompany('');
      await openCompany(selected);
      await loadQueue(filter);
    } catch (cause) {
      setError(operatorErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const trimmedReason = reason.trim();
  // The optional message is the only text the company sees; the internal reason stays in the audit log.
  const companyMessage = toCompany.trim() ? toCompany : undefined;
  const canReview = detail?.company.status === 'unreviewed' || detail?.company.status === 'needs-info';
  // AC1 follow-up: a closed company whose closure skipped a job: the operator closes it here.
  const closedWithJobs = detail?.company.status === 'closed' && detail.jobs.some((job) => job.status === 'published');
  const statusClass = (status: CompanyRow['status']) => `operator-status status-${status.replace('-', '')}`;

  return <main className="operator-page">
    <OperatorHeader current="companies" />
    <div className="operator-content">
      <div className="operator-title-row"><div><p className="operator-eyebrow">COMPANY OPERATIONS</p><h1>Company review</h1><p className="operator-subtitle">Review employer accounts and manage access limits.</p></div><span className="audit-note">Every read and change is audited</span></div>
      <p className="operator-privacy">Operators see company, job and membership-role metadata only. Candidate data is not available here.</p>
      <nav className="operator-filters" aria-label="Company status">
        {STATUS_FILTERS.map(([status, label]) => <button key={status} type="button" aria-pressed={filter === status} className={filter === status ? 'selected' : ''} onClick={() => { setFilter(status); setSelected(null); setDetail(null); setNotice(''); }}>
          {label}{filter === status && <span>{companies.length}</span>}
        </button>)}
      </nav>
      <div className="operator-grid">
        <section className="operator-queue" aria-label="Companies">
          <div className="queue-heading"><h2>{STATUS_LABEL[filter]}</h2><span>{companies.length}</span></div>
          {companies.length ? companies.map((company) => <button key={company.id} type="button" className={`company-row ${selected === company.id ? 'active' : ''}`} onClick={() => void openCompany(company.id)} aria-pressed={selected === company.id}>
            <span className="company-row-top"><strong>{company.name}</strong><span className={statusClass(company.status)}>{STATUS_LABEL[company.status]}</span></span>
            <span className="company-row-meta">{company.website || 'Website not provided'}</span>
            <span className="company-row-meta">{company.domainVerified ? 'Domain verified' : 'Domain not verified'}</span>
            {jobsLeftOpenText(company.jobsLeftOpen ?? null) && <span className="company-row-flag">{jobsLeftOpenText(company.jobsLeftOpen ?? null)}</span>}
          </button>) : <div className="operator-empty"><strong>{error === 'forbidden' ? 'Operator access required' : 'No companies in this view'}</strong><p>{error === 'forbidden' ? 'Sign in with an operator account to access company operations.' : 'Companies with this status will appear here.'}</p></div>}
        </section>
        <section className="operator-detail" aria-label="Company details">
          {detail ? <>
            <div className="detail-heading"><div><p className="operator-eyebrow">COMPANY</p><h2>{detail.company.name}</h2></div><span className={statusClass(detail.company.status)}>{STATUS_LABEL[detail.company.status]}</span></div>
            <dl className="metadata-grid"><div><dt>Website</dt><dd>{detail.company.website || 'Not provided'}</dd></div><div><dt>Domain</dt><dd>{detail.company.domainVerified ? 'Verified' : 'Not verified'}</dd></div><div><dt>Daily reveal quota</dt><dd>{detail.company.revealQuota}</dd></div><div><dt>Active memberships</dt><dd>Admins {detail.memberships.active.admin} · Recruiters {detail.memberships.active.recruiter} · Viewers {detail.memberships.active.viewer}</dd></div><div><dt>Removed memberships</dt><dd>{detail.memberships.removed}</dd></div></dl>
            <div className="detail-section"><div className="section-heading"><h3>Jobs</h3><span>{detail.jobs.length}</span></div>{detail.jobs.length ? <ul className="job-list">{detail.jobs.map((job) => <li key={job.id}><span>Job record</span><span className="job-status">{job.status}</span>
              {closedWithJobs && job.status === 'published' && <button type="button" className="job-close" disabled={busy || !trimmedReason} onClick={() => void runAction(() => closeJobLeftOpen({ companyId: selected!, jobId: job.id, reason }), 'Job closed.')}>Close job</button>}
            </li>)}</ul> : <p className="muted-copy">No jobs on record.</p>}
              {closedWithJobs && <p className="muted-copy">The company’s closure couldn’t close these jobs. Candidates can’t see them, as the company is closed. Close each one with an internal reason below.</p>}</div>
            <div className="detail-section action-section"><h3>Company actions</h3>
              {canReview && <div className="action-block"><p>Choose a review outcome.</p><div className="action-buttons"><button className="action-primary" disabled={busy || !trimmedReason} onClick={() => void runAction(() => review({ companyId: selected!, outcome: 'approved', reason, message: companyMessage }), 'Company approved.')}>Approve</button><button disabled={busy || !trimmedReason} onClick={() => void runAction(() => review({ companyId: selected!, outcome: 'needs-info', reason, message: companyMessage }), 'Information requested.')}>Needs info</button><button className="action-danger" disabled={busy || !trimmedReason} onClick={() => void runAction(() => review({ companyId: selected!, outcome: 'rejected', reason, message: companyMessage }), 'Company rejected.')}>Reject</button></div></div>}
              <div className="action-block quota-block"><label htmlFor="operator-quota">Daily reveal quota</label><div className="quota-entry"><input id="operator-quota" inputMode="numeric" type="number" step="1" value={quota} onChange={(event) => setQuota(event.target.value)} /><button disabled={busy || !selected || !trimmedReason} onClick={() => void runAction(() => setQuotaMutation({ companyId: selected!, quota: Number(quota), reason }), 'Quota updated.')}>Update quota</button></div><p className="muted-copy">The service checks the permitted quota range.</p></div>
              <div className="action-block"><label htmlFor="operator-reason">Internal reason (not shown to the company)</label><textarea id="operator-reason" rows={3} maxLength={128} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Required for every change" /></div>
              {(canReview || detail.company.status === 'approved' || detail.company.status === 'suspended') && <div className="action-block"><label htmlFor="operator-message">Message to the company (optional)</label><textarea id="operator-message" rows={3} maxLength={2000} value={toCompany} onChange={(event) => setToCompany(event.target.value)} placeholder="Shown in the company's review history" /></div>}
              {detail.company.status === 'approved' && <div className="action-block"><button className="action-danger" disabled={busy || !trimmedReason} onClick={() => void runAction(() => suspend({ companyId: selected!, reason, message: companyMessage }), 'Company suspended.')}>Suspend company</button><p className="muted-copy">Suspension permanently revokes active reveal grants.</p></div>}
              {detail.company.status === 'suspended' && <div className="action-block"><button className="action-primary" disabled={busy || !trimmedReason} onClick={() => void runAction(() => reinstate({ companyId: selected!, reason, message: companyMessage }), 'Company reinstated.')}>Reinstate company</button><p className="muted-copy">Previously revoked grants stay revoked.</p></div>}
            </div>
          </> : <div className="detail-placeholder"><span className="placeholder-mark">↗</span><h2>Select a company</h2><p>Company details and available actions will appear here.</p></div>}
        </section>
      </div>
      <div className="operator-feedback" aria-live="polite" role={error ? 'alert' : 'status'}>{error || notice}</div>
    </div>
  </main>;
}
