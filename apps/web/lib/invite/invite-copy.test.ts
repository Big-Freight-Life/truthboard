import { describe, expect, it } from 'vitest';
import { OPENED_NOTE, bannerCopy, inviteErrorMessage, linkCounts, payText, referrerCounts, sharedFigure } from './invite-copy';

describe('invite copy', () => {
  it('maps refusals to plain messages, including the email list and rate limit shapes', () => {
    expect(inviteErrorMessage({ data: 'link_used' })).toBe('This link has been used, so it can’t be removed.');
    expect(inviteErrorMessage({ data: { code: 'emails_invalid', positions: [2], badCount: 1 } })).toBe('Entry 2 in your list doesn’t look like an email address.');
    expect(inviteErrorMessage({ data: { code: 'emails_invalid', positions: [2, 5], badCount: 2 } })).toBe('Entries 2 and 5 in your list don’t look like email addresses.');
    expect(inviteErrorMessage({ data: { code: 'emails_invalid', positions: [1, 4, 9], badCount: 3 } })).toBe('Entries 1, 4 and 9 in your list don’t look like email addresses.');
    expect(inviteErrorMessage({ data: { code: 'emails_invalid', positions: [1, 4, 9], badCount: 7 } })).toBe('7 entries in your list don’t look like email addresses, starting with entries 1, 4 and 9.');
    // Anything else in the payload (an old server's addresses, say) is never shown.
    expect(inviteErrorMessage({ data: { code: 'emails_invalid', bad: ['nope@'], positions: 'x' } })).toBe('Check the email addresses.');
    expect(inviteErrorMessage({ data: { code: 'rate_limited', message: 'Too many attempts. Try again in about 2 minutes.' } })).toMatch(/2 minutes/);
    expect(inviteErrorMessage({ data: 'something_internal' })).toBe('Something went wrong. Try again.');
    expect(inviteErrorMessage(new Error('Server Error: stack details'))).toBe('Something went wrong. Try again.');
  });

  it('shows a hidden small shared count as hidden, never as a number', () => {
    expect(linkCounts({ opened: 5, started: 2, shared: null })).toBe('5 opened · 2 started · shared hidden');
    expect(linkCounts({ opened: 5, started: 3, shared: 1 })).toBe('5 opened · 3 started · 1 shared');
    expect(linkCounts({ opened: 300, started: 300, shared: 200, sharedMore: true })).toBe('300 opened · 300 started · at least 200 shared');
    expect(linkCounts({ opened: 5, started: 2, shared: null, sharedMore: true })).toBe('5 opened · 2 started · shared hidden');
  });

  it('says opened is a rough, per-browser measure', () => {
    expect(OPENED_NOTE).toMatch(/browsers, not people/);
    expect(OPENED_NOTE).toMatch(/rough/);
  });

  it('writes a total shared figure: hidden as null, "at least" past the count budget', () => {
    expect(sharedFigure(null, false)).toBeNull();
    expect(sharedFigure(null, true)).toBeNull();
    expect(sharedFigure(4, false)).toBe('4');
    expect(sharedFigure(200, true)).toBe('at least 200');
  });

  it('gives a referrer nothing below 3 opened, and shared only from 3 started (prototype refBlock)', () => {
    expect(referrerCounts({ ready: false })).toMatch(/Counts appear once 3 or more people open your link/);
    expect(referrerCounts({ ready: true, opened: 4, started: 2, shared: null })).toBe('4 opened · 2 started · Shared shows at 3 starts');
    expect(referrerCounts({ ready: true, opened: 5, started: 3, shared: 1 })).toBe('5 opened · 3 started · 1 shared');
    expect(referrerCounts({ ready: true, opened: 300, started: 300, shared: 200 }, true)).toBe('300 opened · 300 started · at least 200 shared');
  });

  it('writes the pay range as the prototype does, and nothing when it is missing', () => {
    expect(payText({ min: 120000, max: 150000, period: 'year' })).toBe('$120,000 to $150,000 a year (USD)');
    expect(payText({ min: 40, max: 55, period: 'hour' })).toBe('$40 to $55 an hour (USD)');
    expect(payText({ min: null, max: 55, period: 'hour' })).toBeNull();
  });

  it('says sharing is optional and why it is not ready yet', () => {
    const base = { company: 'Northfield', jobTitle: 'Analyst', open: true, shared: false };
    expect(bannerCopy({ ...base, shareProblem: null }).text).toMatch(/^Share your approved samples.*Optional: your application continues either way\.$/);
    expect(bannerCopy({ ...base, shareProblem: 'sharing_choices_needed' }).text).toMatch(/Confirm your sharing choices/);
    expect(bannerCopy({ ...base, shareProblem: 'no_approved_sample' }).text).toMatch(/Approve at least one sample first/);
    expect(bannerCopy({ ...base, shared: true, shareProblem: null }).title).toBe('Shared with Northfield for Analyst');
    expect(bannerCopy({ ...base, open: false, shareProblem: null }).title).toBe('Northfield’s invite for Analyst has ended');
  });
});
