import { ConvexError } from 'convex/values';
import { describe, expect, it } from 'vitest';
import { companyErrorCode, companyErrorMessage, companyStage, jobLabel, STEP_INDEX } from './company-copy';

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
  });

  it('names the company domain in the wrong-domain message when it is known', () => {
    expect(companyErrorMessage(new ConvexError('email_wrong_domain'), 'larkspur.example')).toBe('Use a work email at larkspur.example.');
    expect(companyErrorMessage(new ConvexError('email_wrong_domain'))).toBe('Use a work email at your company’s domain.');
  });

  it('labels a job by a short id until jobs have titles', () => {
    expect(jobLabel('k57abcdefghijk123456')).toBe('Job 123456');
  });
});
