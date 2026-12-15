import { POLICY_TITLE } from '@truthboard/core';
import { ConvexError } from 'convex/values';
import { describe, expect, it } from 'vitest';
import { GPC_LINE, POLICY_COPY, POLICY_PAGE_COPY, acceptedLine, currentLine, policyDay, policyErrorCode, policyErrorMessage, updateHeading, updateLead } from './policy-copy';

// Ported from prototype/test.mjs (claims.js re-consent).
const BAD = /Truthboard staff|Contact Truthboard|Truthboard operator|Staff sign in/;
const MONEY = /pric|pilot|billing|invoice|subscription fee|per seat|\$\d/i;

describe('policy page copy', () => {
  it('titles match the backend', () => {
    expect(POLICY_COPY.candidate[0]).toBe(POLICY_TITLE.candidate);
    expect(POLICY_COPY.employer[0]).toBe(POLICY_TITLE.employer);
  });

  it('says what was updated, its version and date, and to accept', () => {
    expect(updateHeading('candidate')).toBe('We updated the privacy notice and candidate terms');
    expect(updateHeading('employer')).toBe('We updated the employer terms');
    expect(updateLead('1.1', '2027-01-05')).toBe('Version 1.1, effective Jan 5, 2027. Accept to continue.');
    expect(updateLead('2', '')).toBe('Version 2. Accept to continue.');
    expect(policyDay('not a date')).toBe('not a date');
  });

  it('lists the current version, or that nobody is asked yet', () => {
    expect(currentLine('candidate', { version: '1.2', effective: '2027-03-01' })).toBe('Candidates · v1.2 · effective Mar 1, 2027');
    expect(currentLine('employer', null)).toMatch(/^Employer users · No version published yet\. Nobody is asked/);
  });

  it('writes the activity lines', () => {
    expect(acceptedLine('candidate', '1.1')).toBe('Accepted the privacy notice and candidate terms v1.1');
    expect(acceptedLine('employer', '3')).toBe('Accepted the employer terms v3');
    expect(GPC_LINE).toBe('Global Privacy Control signal recorded: opted out of selling and sharing');
  });

  it('maps backend codes to messages, never server text', () => {
    expect(policyErrorMessage(new ConvexError('invalid_version'))).toBe('Use a version number like 1.1.');
    expect(policyErrorMessage(new ConvexError('version_not_after_current'), '1.1')).toBe('Use a version after 1.1.');
    expect(policyErrorMessage(new ConvexError('summary_too_short'))).toBe('Say what changed, so people can decide.');
    expect(policyErrorMessage(new ConvexError('summary_too_long'))).toBe('Keep the summary to 400 characters.');
    expect(policyErrorMessage(new ConvexError('invalid_effective_date'))).toBe('Choose the date it takes effect.');
    expect(policyErrorCode(new Error('[Request ID: x] Server Error Uncaught ConvexError: policy_version_changed'))).toBe('policy_version_changed');
    expect(policyErrorMessage(new Error('Uncaught TypeError: secret detail'))).toBe('That action could not be completed. Try again.');
    expect(policyErrorCode({ data: 'constructor' })).toBe('request_failed');
  });

  it('uses operator-neutral wording and no pricing, pilot or billing text', () => {
    const lines = [...Object.values(POLICY_PAGE_COPY), updateHeading('candidate'), updateHeading('employer'), currentLine('candidate', null), GPC_LINE];
    for (const code of ['invalid_kind', 'invalid_version', 'summary_too_short', 'policy_version_changed', 'no_policy', 'wrong_policy', 'forbidden']) lines.push(policyErrorMessage(new ConvexError(code)));
    for (const line of lines) {
      expect(line).not.toMatch(BAD);
      expect(line).not.toMatch(MONEY);
    }
  });
});
