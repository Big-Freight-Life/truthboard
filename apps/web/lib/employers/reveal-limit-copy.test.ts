import { REVEAL_SAFETY_LIMIT } from '@truthboard/core';
import { describe, expect, it } from 'vitest';
import { REVEALS_INCLUDED_LINE, revealLimitNotice } from './reveal-limit-copy';

// Ported from prototype/test.mjs (app.js safety limit; employers.js). Open source only: nothing is sold.
const SOLD = /pricing|\bprices?\b|\bpilots?\b|billing|\bbill(s|ed)?\b|purchase|checkout|free trial|subscription|upgrade|buy|top up|reveal packs?|add reveals/i;

describe('reveal safety limit wording', () => {
  it('explains that reveals are included, with the safety limit', () => {
    expect(REVEALS_INCLUDED_LINE).toBe(`Reveals are included. A safety limit of ${REVEAL_SAFETY_LIMIT} a day protects candidates from mass reveals.`);
  });

  it('says when reveals open again, at the next Central midnight', () => {
    // Midnight Central on Jan 16, 2027 is 06:00 UTC.
    expect(revealLimitNotice('safety', Date.parse('2027-01-16T06:00:00Z'))).toBe('You’ve reached today’s safety limit. Reveals open again at 12:00 AM Central time on Jan 16.');
    // Summer: 05:00 UTC.
    expect(revealLimitNotice('safety', Date.parse('2027-07-05T05:00:00Z'))).toBe('You’ve reached today’s safety limit. Reveals open again at 12:00 AM Central time on Jul 5.');
    expect(revealLimitNotice('quota', Date.parse('2027-01-16T06:00:00Z'))).toBe('You’ve reached today’s reveal limit for your company. Reveals open again at 12:00 AM Central time on Jan 16.');
  });

  it('offers no way to buy or raise reveals', () => {
    for (const line of [REVEALS_INCLUDED_LINE, revealLimitNotice('safety', 0), revealLimitNotice('quota', 0)]) expect(line).not.toMatch(SOLD);
  });
});
