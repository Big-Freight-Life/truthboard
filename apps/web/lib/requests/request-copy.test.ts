import { describe, expect, it } from 'vitest';
import { BLOCKER_NOTE, REQUEST_BADGE, historyText, queueTabs, requestErrorMessage, rowLine, startLabel } from './request-copy';

describe('request copy', () => {
  it('labels each status as the prototype', () => {
    expect(REQUEST_BADGE).toEqual({
      draft: ['Draft', ''], submitted: ['Waiting for approval', 'live'], changes: ['Changes requested', 'warn'],
      approved: ['Approved', 'ok'], declined: ['Declined', ''], withdrawn: ['Withdrawn', ''],
    });
  });

  it('says what each history entry was, as the prototype', () => {
    expect(['started', 'submitted', 'changes', 'resubmitted', 'approved'].map((a) => historyText(a as never, null))).toEqual(
      ['Started a draft', 'Submitted for approval', 'Asked for changes', 'Resubmitted with changes', 'Approved · draft job created'],
    );
    expect(historyText('declined', null)).toBe('Declined');
    expect(historyText('withdrawn', null)).toBe('Withdrawn');
    expect(historyText('restarted_from', 'Dock Planner')).toBe('Started again from “Dock Planner”');
    expect(historyText('restarted_from', null)).toBe('Started again from an earlier request');
    expect(historyText('restarted_as', null)).toBe('Started again as a new draft');
  });

  it('formats start dates and list rows', () => {
    expect(startLabel('2027-03-01')).toBe('Mar 1, 2027');
    expect(startLabel('')).toBe('');
    expect(rowLine(2, '2027-03-01')).toBe('2 openings · from Mar 1, 2027');
    expect(rowLine(1, '')).toBe('1 opening');
    expect(rowLine(null, '')).toBe('0 openings');
  });

  it('counts the queue tabs', () => {
    expect(queueTabs(['submitted', 'approved', 'submitted', 'declined'])).toEqual([
      { id: 'open', label: 'Waiting', count: 2 }, { id: 'all', label: 'All', count: 4 },
    ]);
  });

  it('maps refusals to messages and never shows a raw error or an inherited name', () => {
    expect(requestErrorMessage({ data: 'request_state' })).toMatch(/moved on/);
    expect(requestErrorMessage({ data: 'constructor' })).toBe('Something went wrong. Try again.');
    expect(requestErrorMessage({ data: '__proto__' })).toBe('Something went wrong. Try again.');
    expect(requestErrorMessage(new Error('boom'))).toBe('Something went wrong. Try again.');
  });

  it('explains a request no one can decide and points to the approvals setting', () => {
    expect(BLOCKER_NOTE.approver_wrote_it.text).toBe('The named approver wrote this request, so no one can decide it. An Admin can change the approver in Settings.');
    expect(BLOCKER_NOTE.approver_wrote_it.href).toBe('/recruiter/settings/approvals');
  });
});
