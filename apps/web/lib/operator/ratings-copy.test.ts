import { ConvexError } from 'convex/values';
import { describe, expect, it } from 'vitest';
import { PAUSE_REASON_TEXT, TURN_ON_RULES, onSummary, pauseText, ratingsErrorCode, ratingsErrorMessage, stateName, stateStatus } from './ratings-copy';

const MONEY = /pric|pilot|billing|invoice|subscription fee|per seat|\$\d/i;
const BAD = /Truthboard staff|Contact Truthboard|Truthboard operator/;
const at = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

describe('AI ratings by state copy', () => {
  it('names states, with an unknown code shown as itself', () => {
    expect(stateName('TX')).toBe('Texas');
    expect(stateName('NYC')).toBe('New York City, New York');
    expect(stateName('ZZ')).toBe('ZZ');
  });

  it('summarises where ratings are on, and says the evidence is read with no rating elsewhere', () => {
    expect(onSummary([], false)).toBe('AI ratings are off in every state. People read the evidence with no rating.');
    expect(onSummary(['CO', 'TX'], false)).toBe('On in Colorado, Texas. Everywhere else, people read the evidence with no rating.');
    expect(onSummary(['TX'], true)).toMatch(/^AI ratings are paused everywhere until a new bias audit is recorded/);
  });

  it('says why and since when ratings are paused, or when the latest audit is dated', () => {
    expect(pauseText({ paused: true, pauseReason: 'model', pausedSince: at('2026-12-10'), auditedOn: null })).toBe('Paused on Dec 10, 2026 because the model changed. AI ratings stay off in every state until a new bias audit is recorded here.');
    expect(pauseText({ paused: true, pauseReason: null, pausedSince: null, auditedOn: null })).toBe('Paused. AI ratings stay off in every state until a new bias audit is recorded here.');
    expect(pauseText({ paused: false, pauseReason: null, pausedSince: null, auditedOn: at('2026-12-14') })).toBe('Not paused. The latest bias audit recorded is dated Dec 14, 2026.');
    expect(pauseText({ paused: false, pauseReason: null, pausedSince: null, auditedOn: null })).toBe('Not paused. No bias audit has been recorded here yet.');
    expect(Object.keys(PAUSE_REASON_TEXT)).toEqual(['provider', 'model', 'threshold', 'question_set', 'assistant_model']);
  });

  it('marks a state on, on but paused, or off', () => {
    expect([stateStatus(true, false), stateStatus(true, true), stateStatus(false, true), stateStatus(false, false)]).toEqual(['On', 'On, paused', 'Off', 'Off']);
  });

  it('shows only documented codes, never server details', () => {
    expect(ratingsErrorCode(new ConvexError('note_required'))).toBe('note_required');
    expect(ratingsErrorMessage(new ConvexError('date_before_pause'))).toMatch(/before the pause began/);
    expect(ratingsErrorCode(new Error('[CONVEX M(ratings/settings:setState)] Uncaught ConvexError: ratings_paused'))).toBe('ratings_paused');
    expect(ratingsErrorCode(new Error('Server error: table ratingStates at /srv/x'))).toBe('request_failed');
    expect(ratingsErrorMessage('anything')).toBe('That action could not be completed. Try again.');
  });

  it('never claims notices are sent, and has no pricing or vendor wording', () => {
    const all = [...TURN_ON_RULES, onSummary(['TX'], false), ...Object.values(PAUSE_REASON_TEXT)].join(' ');
    expect(all).not.toMatch(/notif|notice/i);
    expect(all).not.toMatch(MONEY);
    expect(all).not.toMatch(BAD);
  });
});
