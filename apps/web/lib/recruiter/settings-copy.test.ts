import { ConvexError } from 'convex/values';
import { describe, expect, it } from 'vitest';
import { RIGHT_NAMES, rightsFor } from '../../../../convex/authz/rights';
import { COMPANY_ROLES } from '../../../../convex/authz/contract';
import { RIGHT_LABEL, RIGHT_VALUE, SETTINGS_TABS, auditActor, auditHeadline, auditNote, isSettingsTab, settingsErrorCode, settingsErrorMessage, settingsTabTitle } from './settings-copy';

describe('company settings copy (E1)', () => {
  it('names every right and every value the roles matrix can show', () => {
    for (const right of RIGHT_NAMES) expect(RIGHT_LABEL[right], right).toBeTruthy();
    expect(Object.keys(RIGHT_LABEL).sort()).toEqual([...RIGHT_NAMES].sort());
    for (const role of COMPANY_ROLES) for (const right of RIGHT_NAMES) expect(RIGHT_VALUE[rightsFor(role)[right]], `${role} ${right}`).toBeDefined();
    expect(new Set(Object.values(RIGHT_LABEL)).size).toBe(RIGHT_NAMES.length);
  });

  it('has the prototype tabs E1 and AC1 build, and nothing else opens', () => {
    expect(SETTINGS_TABS.map(([id]) => id)).toEqual(['roles', 'approvals', 'security', 'templates', 'defaults', 'audit', 'data']);
    expect(settingsTabTitle('security')).toBe('Security');
    expect(settingsTabTitle('data')).toBe('Data');
    expect(settingsTabTitle('templates')).toBe('Notification templates');
    expect(isSettingsTab('audit')).toBe(true);
    expect(isSettingsTab('reminders')).toBe(false);
    expect(isSettingsTab('constructor')).toBe(false);
  });

  it('shows the prototype sentence for each refusal, and never a server detail', () => {
    expect(settingsErrorMessage(new ConvexError('template_link'))).toBe('Leave out links. Truthboard adds the invite link. Text such as “e.g.” or “Node.js” also counts as a link here, so rephrase it.');
    expect(settingsErrorMessage(new ConvexError('second_ok_needs_two'))).toBe('A second OK needs at least two Admins or Recruiters on the team.');
    expect(settingsErrorMessage(new ConvexError('subject_too_long'))).toBe('Keep the subject to 120 characters.');
    expect(settingsErrorMessage(new ConvexError('intro_too_long'))).toBe('Keep the intro to 600 characters.');
    expect(settingsErrorMessage(new ConvexError('forbidden'))).toBe('Only Admins can change settings.');
    expect(settingsErrorMessage(new ConvexError('subject_line_break'))).toBe('Keep the subject on one line.');
    expect(settingsErrorMessage(new ConvexError('template_characters'))).toBe('Remove hidden, control or combining characters, such as zero-width spaces, direction marks or emoji variation selectors.');
    expect(settingsErrorCode(new Error('[CONVEX M(employer/settings:saveTemplate)] Uncaught ConvexError: template_required_wording'))).toBe('template_required_wording');
    expect(settingsErrorMessage(new Error('Uncaught Error: table companyAudit at db.ts:41'))).toBe('That didn’t save. Try again.');
  });

  it('names the placeholder that is not allowed, from what the Admin typed', () => {
    expect(settingsErrorMessage(new ConvexError('template_placeholder'), { subject: 'Hi {name}', intro: 'For {job}' })).toBe('{name} isn’t available here. Use {job} or {company}.');
    expect(settingsErrorMessage(new ConvexError('template_placeholder'))).toBe('Use only {job} and {company}.');
  });

  it('writes the audit log as the prototype does', () => {
    expect(auditHeadline({ area: 'approvals', action: 'approver.named', changes: [{ field: 'jobRequestApprover', from: 'any', to: 'morgan@acme.example' }] })).toBe('Job requests are now approved by morgan@acme.example');
    expect(auditHeadline({ area: 'approvals', action: 'approver.any', changes: [] })).toBe('Job requests are now approved by any Admin');
    expect(auditHeadline({ area: 'approvals', action: 'approver.cleared', changes: [{ field: 'jobRequestApprover', from: 'morgan@acme.example', to: 'any' }] })).toBe('Any Admin now approves job requests: morgan@acme.example left the team');
    expect(auditHeadline({ area: 'approvals', action: 'secondOk.on', changes: [] })).toBe('Turned on a second OK for reveals');
    expect(auditHeadline({ area: 'approvals', action: 'secondOk.off', changes: [] })).toBe('Turned off the second OK for reveals');
    const saved = { area: 'templates', action: 'template.saved', changes: [{ field: 'invite.subject', from: 'a', to: 'Your work for {job}' }, { field: 'invite.intro', from: 'b', to: 'c' }] };
    expect(auditHeadline(saved)).toBe('Edited the invite message subject and intro');
    expect(auditNote(saved)).toBe('Subject: Your work for {job}');
    expect(auditHeadline({ area: 'templates', action: 'template.saved', changes: [{ field: 'update.intro', from: 'b', to: 'c' }] })).toBe('Edited the candidate updates intro');
    expect(auditHeadline({ area: 'templates', action: 'template.reset', changes: [{ field: 'referral.subject', from: 'x', to: 'y' }] })).toBe('Restored the default referral message');
    expect(auditHeadline({ area: 'defaults', action: 'defaults.changed', changes: [{ field: 'minSamples', from: '2', to: '3' }, { field: 'timeZone', from: 'America/Chicago', to: 'America/Denver' }] }))
      .toBe('Changed company defaults: enough evidence from 2 to 3 samples for new jobs; time zone from Central to Mountain');
    expect(auditHeadline({ area: 'defaults', action: 'defaults.changed', changes: [{ field: 'timeZone', from: 'America/Chicago', to: 'Pacific/Honolulu' }] })).toBe('Changed company defaults: time zone from Central to Hawaii');
  });

  it('writes company and team changes, and a plain line for anything unknown', () => {
    expect(auditHeadline({ area: 'team', action: 'team.invited', changes: [{ field: 'member', from: '', to: 'kai@acme.example' }, { field: 'role', from: '', to: 'hiring_manager' }] })).toBe('Invited kai@acme.example as Hiring manager');
    expect(auditHeadline({ area: 'team', action: 'team.joined', changes: [{ field: 'member', from: '', to: 'kai@acme.example' }, { field: 'role', from: '', to: 'recruiter' }] })).toBe('kai@acme.example joined as Recruiter');
    expect(auditHeadline({ area: 'team', action: 'team.removed', changes: [{ field: 'member', from: 'kai@acme.example', to: '' }] })).toBe('Removed kai@acme.example from the team');
    expect(auditHeadline({ area: 'team', action: 'team.invite.cancelled', changes: [{ field: 'member', from: 'kai@acme.example', to: '' }] })).toBe('Cancelled the invitation to kai@acme.example');
    expect(auditHeadline({ area: 'company', action: 'company.profile', changes: [{ field: 'name', from: 'A', to: 'B' }, { field: 'city', from: 'C', to: 'D' }] })).toBe('Edited the company name, city');
    expect(auditHeadline({ area: 'company', action: 'company.domain.verified', changes: [{ field: 'domain', from: '', to: 'acme.example' }] })).toBe('Verified acme.example');
    expect(auditHeadline({ area: 'company', action: 'company.review.needs-info', changes: [] })).toBe('The operator asked for more information');
    expect(auditHeadline({ area: 'company', action: 'company.review.approved', changes: [] })).toBe('The company was approved');
    expect(auditHeadline({ area: 'company', action: 'company.review.something', changes: [] })).toBe('The company’s review status changed');
    expect(auditHeadline({ area: 'company', action: 'company.suspended', changes: [] })).toBe('The company was suspended');
    expect(auditHeadline({ area: 'company', action: 'mystery', changes: [] })).toBe('Changed a setting');
  });

  it('(AC1) writes security, account and data changes', () => {
    const policy = [{ field: 'requireTwoStep', from: 'false', to: 'true' }, { field: 'sessionHours', from: '168', to: '24' }, { field: 'domainOnly', from: 'true', to: 'false' }];
    expect(auditHeadline({ area: 'security', action: 'security.policy_changed', changes: policy })).toBe('Changed the security policy: two-step verification required for everyone who can reveal; session length from 7 days to 1 day; sign-in no longer limited to the verified domain');
    expect(auditHeadline({ area: 'account', action: 'account.email_updated', changes: [{ field: 'email', from: 'a@gmail.com', to: 'a@acme.example' }] })).toBe('Changed their work email to a@acme.example');
    expect(auditHeadline({ area: 'account', action: 'account.two_step_off', changes: [] })).toBe('Turned off two-step verification');
    expect(auditHeadline({ area: 'account', action: 'account.passkey_removed', changes: [] })).toBe('Removed a passkey');
    expect(auditHeadline({ area: 'data', action: 'data.company_exported', changes: [] })).toBe('Exported company data');
    expect(auditHeadline({ area: 'data', action: 'data.closure_scheduled', changes: [] })).toBe('Scheduled the company closure');
    expect(auditHeadline({ area: 'data', action: 'data.closure_cancelled', changes: [] })).toBe('Cancelled the company closure');
    expect(auditHeadline({ area: 'data', action: 'data.closure_ran', changes: [{ field: 'jobsClosed', from: '0', to: '3' }] })).toBe('Closed the company: 3 published jobs closed');
    expect(auditHeadline({ area: 'data', action: 'data.closure_started', changes: [] })).toBe('Started closing the company');
    expect(auditHeadline({ area: 'data', action: 'data.closure_job_skipped', changes: [] })).toBe('Skipped a job the closure couldn’t close');
    expect(auditHeadline({ area: 'data', action: 'data.closure_job_closed', changes: [] })).toBe('Truthboard closed a job the closure left open');
    for (const code of ['session_length_invalid', 'domain_unverified', 'admin_must_meet_policy', 'export_required', 'name_mismatch', 'closure_scheduled', 'closure_not_scheduled', 'closure_started', 'company_suspended']) {
      expect(settingsErrorCode({ data: code }), code).toBe(code);
      expect(settingsErrorMessage({ data: code }), code).not.toBe(settingsErrorMessage({ data: 'unknown' }));
    }
  });

  it('passes on the server’s rate-limit message', () => {
    expect(settingsErrorMessage({ data: { code: 'rate_limited', message: 'Too many attempts. Try again in about 12 minutes.', retryAfterSeconds: 700 } })).toBe('Too many attempts. Try again in about 12 minutes.');
    expect(settingsErrorMessage({ data: { code: 'rate_limited' } })).toBe('Too many attempts. Try again later.');
    expect(settingsErrorMessage({ data: { code: 'other' } })).toBe(settingsErrorMessage({ data: 'unknown' }));
  });

  it('names who made a change, and Truthboard for an operator or the system', () => {
    expect(auditActor({ kind: 'truthboard' })).toBe('Truthboard');
    expect(auditActor({ kind: 'member', email: 'sam@acme.example', you: true })).toBe('sam@acme.example');
    expect(auditActor({ kind: 'member', email: null, you: false })).toBe('A former teammate');
  });
});
