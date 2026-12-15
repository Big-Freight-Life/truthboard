import { ConvexError } from 'convex/values';
import { describe, expect, it } from 'vitest';
import {
  MODE_COPY, PART_LABEL, SUBPROCESSOR_SENDING_OFF, UNVERIFIED_COPY, companyCountText, instanceErrorCode, instanceErrorMessage, modeLabel, notUsedText, singleBlockedText, whoText,
} from './instance-copy';

// Ported from prototype/test.mjs (instance.js, fulfil.js).
const BAD = /Truthboard staff|Contact Truthboard|Truthboard is down for maintenance|Truthboard operator|Truthboard indemnifies|Truthboard’s commitments|Staff sign in/;
const MONEY = /pric|pilot|billing|invoice|subscription fee|per seat|\$\d/i;

describe('instance page copy', () => {
  it('names both modes and marks single as the usual choice, without choosing it', () => {
    expect(modeLabel('single')).toBe('Single company (usual for a new instance)');
    expect(modeLabel('multiple')).toBe('Multiple companies');
    expect(MODE_COPY.multiple[1]).toBe('Several organizations, each approved by the operator before it can publish.');
  });

  it('explains why single company is unavailable, and that switching never removes a company', () => {
    expect(singleBlockedText('too_many_companies', 3)).toBe('Single company needs one company or none. There are 3 companies here now, and switching never removes one.');
    expect(singleBlockedText('too_many_companies', 1000)).toMatch(/There are 1000\+ companies here now/);
    expect(singleBlockedText('company_suspended', 1)).toMatch(/only company here is suspended/);
    expect(companyCountText(999)).toBe('999 companies');
    expect(companyCountText(1000)).toBe('1000+ companies');
  });

  it('says who the instance is run for', () => {
    expect(whoText('single', { name: 'Northfield Freight', domain: 'northfield.example' }, 1)).toBe('This Truthboard is run for Northfield Freight (northfield.example).');
    expect(whoText('single', null, 0)).toBe('No company yet. The first company set up here is approved once its domain is verified.');
    expect(whoText('single', null, 1)).toMatch(/No other company can be set up meanwhile/);
    expect(whoText('multiple', null, 1)).toBe('1 company on this instance.');
    expect(companyCountText(2)).toBe('2 companies');
    expect(notUsedText('Northfield Freight')).toMatch(/run for Northfield Freight\. It was approved automatically/);
  });

  it('uses operator-neutral wording and no pricing, pilot or billing text', () => {
    const lines = [modeLabel('single'), modeLabel('multiple'), ...Object.values(MODE_COPY).flat(), singleBlockedText('too_many_companies', 2), singleBlockedText('company_suspended', 1), whoText('single', null, 0), notUsedText(null), notUsedText('X'), SUBPROCESSOR_SENDING_OFF, ...Object.values(PART_LABEL), ...Object.values(UNVERIFIED_COPY), whoText('single', null, 1)];
    for (const code of ['forbidden', 'too_many_companies', 'company_suspended', 'message_required', 'reason_required', 'single_company_instance', 'instance_settings_ambiguous', 'instance_name_too_long', 'not_found', 'already_resolved']) lines.push(instanceErrorMessage(new ConvexError(code)));
    for (const line of lines) {
      expect(line).not.toMatch(BAD);
      expect(line).not.toMatch(MONEY);
    }
  });

  it('warns that rejecting a company waiting for domain verification can’t be undone', () => {
    expect(UNVERIFIED_COPY.warning).toMatch(/^Rejecting can’t be undone/);
  });

  it('says subprocessor announcements are not sent yet, rather than pretending to send them', () => {
    expect(SUBPROCESSOR_SENDING_OFF).toMatch(/Nothing is stored or sent yet/);
  });

  it('shows only documented codes, matched whole, never a server detail', () => {
    expect(instanceErrorCode(new ConvexError('too_many_companies'))).toBe('too_many_companies');
    expect(instanceErrorCode(new Error('[CONVEX M(instance/settings:setMode)] Uncaught ConvexError: company_suspended'))).toBe('company_suspended');
    expect(instanceErrorCode(new Error('Uncaught Error: table scan at instance.ts:41'))).toBe('request_failed');
    expect(instanceErrorMessage(new ConvexError('internal detail'))).toBe('That action could not be completed. Try again.');
  });
});
