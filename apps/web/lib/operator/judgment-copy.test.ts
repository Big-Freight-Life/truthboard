import { ConvexError } from 'convex/values';
import { describe, expect, it } from 'vitest';
import { ANCHORS_V1, QUESTION_SET_V1 } from '@truthboard/core';
import * as copy from './judgment-copy';
import { PROVIDERS, answerLabel, evaluationSummary, judgmentErrorCode, judgmentErrorMessage, percent, providerName, setChanges } from './judgment-copy';

const MONEY = /pric|pilot|billing|invoice|subscription fee|per seat|\$\d|per 1M|tokens/i;
const BAD = /Truthboard staff|Contact Truthboard|Truthboard operator/;
const KEYISH = /paste|enter (?:the|your) key|api key:/i;

describe('Judgment model copy', () => {
  it('names the providers, with Gemini not available yet, and never a price', () => {
    expect(PROVIDERS.map((p) => [p.id, p.available])).toEqual([['jev', true], ['gemini', false]]);
    expect(providerName('jev')).toBe('TypeSafe System One (Jev)');
    expect(providerName(null)).toBe('Not on the current list');
    expect(copy.KEY_LINE).toBe('Its key is read from the server environment. It’s never entered here.');
  });

  it('summarises the simulated run against the target', () => {
    expect(evaluationSummary({ passed: 9, total: 10, meetsTarget: true, status: 'draft' })).toBe('On the draft: 9 of 10 pass (90%). Target 90%. Meets the target.');
    expect(evaluationSummary({ passed: 4, total: 8, meetsTarget: false, status: 'live' })).toBe('On the live set: 4 of 8 pass (50%). Target 90%. Below the target.');
    expect(percent(0, 0)).toBe('0%');
    expect(answerLabel('3')).toBe('Level 3');
    expect(answerLabel('unsettled')).toBe('unsettled');
    expect(answerLabel(null)).toBe('—');
  });

  it('lists only the changed questions and anchors, word by word', () => {
    const draft = { questions: { ...QUESTION_SET_V1, ranksPerson: 'Does the line rank a person above others?' }, anchors: [...ANCHORS_V1.slice(0, 4), 'Level 4: several pieces of work.'] };
    const changes = setChanges({ questions: QUESTION_SET_V1, anchors: ANCHORS_V1 }, draft);
    expect(changes.map((c) => c.label)).toEqual(['ranksPerson', 'Anchor level 4']);
    expect(changes[0]!.parts).toEqual([{ t: 'eq', s: 'Does the line rank a ' }, { t: 'del', s: 'person?' }, { t: 'ins', s: 'person above others?' }]);
    expect(setChanges({ questions: QUESTION_SET_V1, anchors: ANCHORS_V1 }, { questions: QUESTION_SET_V1, anchors: ANCHORS_V1 })).toEqual([]);
  });

  it('maps every documented code to a message, and anything else to a generic one', () => {
    for (const code of ['forbidden', 'yes_out_of_bounds', 'below_target', 'not_synthetic', 'judges_the_person', 'provider_unavailable', 'note_required']) {
      expect(judgmentErrorCode(new ConvexError(code))).toBe(code);
    }
    expect(judgmentErrorCode(new Error('[CONVEX M(x)] Uncaught ConvexError: below_target'))).toBe('below_target');
    expect(judgmentErrorCode(new Error('Server Error: secret detail'))).toBe('request_failed');
    expect(judgmentErrorMessage(new ConvexError('no_out_of_bounds'))).toBe('No must be from 0.10 to 0.40.');
  });

  it('carries no price, no operator-specific wording and no key entry', () => {
    const text = JSON.stringify(Object.values(copy).filter((v) => typeof v !== 'function'));
    const messages = ['forbidden', 'below_target', 'invalid_monthly_budget', 'provider_unavailable'].map((c) => judgmentErrorMessage(new ConvexError(c))).join(' ');
    for (const all of [text, messages]) {
      expect(all).not.toMatch(MONEY);
      expect(all).not.toMatch(BAD);
      expect(all).not.toMatch(KEYISH);
    }
  });
});
