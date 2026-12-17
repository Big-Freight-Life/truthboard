import { describe, expect, it } from 'vitest';
import { SESSION_HOURS } from '@truthboard/core';
import { GAPS_EMAIL_HINT, SESSION_LENGTHS, accountErrorMessage, gapText, ownGapText, securityLogText, sessionLengthLabel } from './account-copy';

describe('Your account copy (AC1)', () => {
  it('offers exactly the session lengths the server accepts, each with the prototype label', () => {
    expect([...SESSION_LENGTHS]).toEqual([...SESSION_HOURS]);
    expect(SESSION_LENGTHS.map(sessionLengthLabel)).toEqual(['8 hours', '1 day', '7 days', '30 days']);
  });

  it('turns each refusal code into a sentence, and anything else into a plain retry line', () => {
    const unknown = accountErrorMessage({ data: 'something_else' });
    expect(unknown).toBe('That didn’t save. Try again.');
    for (const code of ['forbidden', 'name_required', 'name_too_long', 'name_characters', 'use_sign_out', 'session_not_found', 'passkey_not_found', 'two_step_required', 'email_not_verified', 'last_admin']) {
      expect(accountErrorMessage({ data: code }), code).not.toBe(unknown);
    }
    expect(accountErrorMessage(new Error('[CONVEX M(employer/account:saveName)] Uncaught ConvexError: name_required'))).toBe('Add your name.');
  });

  it('says why someone does not meet the policy', () => {
    expect(gapText('two_step_off', 'acme.example')).toBe('Two-step verification is off');
    expect(gapText('email_off_domain', 'acme.example')).toBe('Email isn’t at acme.example');
  });

  it('says the gaps list checks the work email on record, while access checks the email each session signed in with', () => {
    expect(GAPS_EMAIL_HINT).toBe('This list checks each teammate’s work email on record. Access checks the email each session signed in with, so the two can differ.');
  });

  it('tells you to sign in again with an email at the domain, as domain-only is a sign-in rule', () => {
    expect(ownGapText('two_step_off', 'acme.example')).toBe('Two-step verification is off');
    expect(ownGapText('email_off_domain', 'acme.example')).toBe('you signed in with an email that isn’t at acme.example, so sign in again with your acme.example email');
    expect(ownGapText('email_off_domain', null)).toContain('the verified domain');
  });

  it('writes each security log line, from display text only', () => {
    expect(securityLogText('session_signed_out', 'Safari on iPhone')).toBe('Signed out of Safari on iPhone');
    expect(securityLogText('other_sessions_signed_out', '1')).toBe('Signed out of 1 other session');
    expect(securityLogText('other_sessions_signed_out', '3')).toBe('Signed out of 3 other sessions');
    expect(securityLogText('passkey_removed', 'Work laptop')).toBe('Removed the passkey Work laptop');
    expect(securityLogText('company_exported', null)).toBe('Exported company data');
  });
});
