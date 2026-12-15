import { ConvexError } from 'convex/values';
import { describe, expect, it } from 'vitest';
import { companyErrorCode, companyErrorMessage, companySteps, companyStage, jobLabel, nameLocked, NOTE_FROM, profileFromCompany, runForMessage, setupHint, stageLead, STEP_INDEX, stepIndex, verifiedApproval } from './company-copy';

describe('company page copy', () => {
  it('maps the server record to the prototype stage: unverified until verified and submitted', () => {
    expect(companyStage(null)).toBe('none');
    expect(companyStage({ verified: false, status: 'unreviewed', submittedAt: null })).toBe('unverified');
    expect(companyStage({ verified: true, status: 'unreviewed', submittedAt: null })).toBe('unverified');
    expect(companyStage({ verified: true, status: 'unreviewed', submittedAt: 5 })).toBe('unreviewed');
    expect(companyStage({ verified: true, status: 'needs-info', submittedAt: 5 })).toBe('needs-info');
    expect(companyStage({ verified: true, status: 'approved', submittedAt: 5 })).toBe('approved');
    expect(companyStage({ verified: true, status: 'something-new', submittedAt: 5 })).toBe('unverified');
    expect(STEP_INDEX.approved).toBe(3);
  });

  it('shows only documented codes, matched whole, and never a server detail', () => {
    expect(companyErrorCode(new ConvexError('domain_taken'))).toBe('domain_taken');
    expect(companyErrorCode(new Error('[CONVEX M(employer/company:create)] Uncaught ConvexError: free_email_domain'))).toBe('free_email_domain');
    // `email_domain_mismatch` contains no other code, and an unknown code or stack is never shown.
    expect(companyErrorCode(new Error('Uncaught Error: internal table scan at db.ts:41'))).toBe('request_failed');
    expect(companyErrorMessage(new ConvexError('internal secret'))).toBe('That action could not be completed. Try again.');
    expect(companyErrorMessage(new ConvexError('job_required'))).toBe('Choose at least one job for a hiring manager.');
    expect(companyErrorMessage(new ConvexError('name_locked'))).toBe('An approved company’s name is locked. Contact support to rename it.');
    expect(companyErrorMessage(new ConvexError('domain_taken'))).toBe('Another company already verified this domain. Ask one of its Admins for an invitation.');
    expect(companyErrorMessage(new Error('invitation_jobs_closed'))).toBe('The jobs on this invitation have closed. Ask an Admin to invite you again.');
  });

  it('names the company domain in the wrong-domain message when it is known', () => {
    expect(companyErrorMessage(new ConvexError('email_wrong_domain'), 'larkspur.example')).toBe('Use a work email at larkspur.example.');
    expect(companyErrorMessage(new ConvexError('email_wrong_domain'))).toBe('Use a work email at your company’s domain.');
  });

  it('fills the profile form only with what the company gave: missing choices stay empty for the form to require', () => {
    const company = { name: 'Larkspur Labs', domain: null, website: '', industry: null, size: null, city: null, state: null, status: 'approved' };
    expect(profileFromCompany(company)).toEqual({ name: 'Larkspur Labs', domain: '', website: '', industry: '', size: '', city: '', state: '' });
    expect(profileFromCompany({ ...company, industry: 'Technology', size: '11–50', city: 'Austin', state: 'TX', domain: 'larkspur.example' }))
      .toEqual({ name: 'Larkspur Labs', domain: 'larkspur.example', website: '', industry: 'Technology', size: '11–50', city: 'Austin', state: 'TX' });
  });

  it('locks the name of an approved or suspended company, and labels who wrote each review-history entry', () => {
    expect(['approved', 'suspended'].map(nameLocked)).toEqual([true, true]);
    expect(['unreviewed', 'needs-info', 'rejected'].map(nameLocked)).toEqual([false, false, false]);
    expect(NOTE_FROM).toEqual({ operator: 'Reviewer', company: 'Company', system: 'Truthboard' });
  });

  it('labels a job by its title, or by a short id when it is no longer listed', () => {
    expect(jobLabel('k57abcdefghijk123456', [{ id: 'k57abcdefghijk123456', title: 'Support Automation Engineer' }])).toBe('Support Automation Engineer');
    expect(jobLabel('k57abcdefghijk123456', [])).toBe('Job 123456');
  });

  // Ported from prototype/test.mjs (instance.js): a single-company instance's company page never mentions a review.
  const WAITING = /waiting for approval|submit (it )?for review|in review|operator review|operator approves|approved company|while you wait/i;

  it('single company: three steps, no review, and approval once the domain is verified', () => {
    expect(companySteps('single')).toEqual(['Create company', 'Verify domain', 'Reveals enabled']);
    expect(companySteps('multiple')).toEqual(['Create company', 'Verify domain', 'Operator review', 'Reveals enabled']);
    expect([stepIndex('none', 'single'), stepIndex('unverified', 'single'), stepIndex('approved', 'single')]).toEqual([0, 1, 2]);
    expect(stepIndex('approved', 'multiple')).toBe(3);
    for (const stage of ['none', 'unverified', 'approved'] as const) expect(stageLead(stage, 'single'), stage).not.toMatch(WAITING);
    expect(stageLead('unverified', 'single')).toBe('Verify your domain to start reading evidence.');
    expect(stageLead('unverified', 'multiple')).toBe('Verify your domain, then submit for review.');
    for (const line of [verifiedApproval('single'), setupHint('single'), runForMessage('Northwind Analytics'), companyErrorMessage(new Error('instance_has_company')), companyErrorMessage(new Error('single_company_instance'))]) expect(line).not.toMatch(WAITING);
    expect(verifiedApproval('single')).toMatch(/approved once the domain was verified/);
    expect(verifiedApproval('multiple')).toBe('Company approval is a separate review by the team that runs this Truthboard.');
  });

  it('single company: a second company is told who the instance is run for, in operator-neutral words', () => {
    expect(runForMessage('Northwind Analytics')).toBe('This Truthboard is run for Northwind Analytics. Ask one of its Admins for an invitation.');
    const BAD = /Truthboard staff|Contact Truthboard|Truthboard operator|pricing|price|pilot|billing|plan\b/i;
    for (const line of [runForMessage('X'), setupHint('single'), setupHint('multiple'), verifiedApproval('single'), verifiedApproval('multiple'), companyErrorMessage(new Error('instance_has_company'))]) expect(line).not.toMatch(BAD);
  });
});
