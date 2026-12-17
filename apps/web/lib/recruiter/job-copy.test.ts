import { describe, expect, it } from 'vitest';
import { CLOSE_REASON_COPY, STATUS_BADGE, countLabel, jobErrorMessage, jobLead, plural, publishStatus, weightLine } from './job-copy';

describe('job copy', () => {
  it('labels each status as the prototype', () => {
    expect(STATUS_BADGE).toEqual({ draft: ['Draft', 'warn'], published: ['Published', 'ok'], closed: ['Closed', ''] });
  });

  it('leads the editor by status and unpublished edits', () => {
    expect(jobLead('draft', false)).toBe('Write a clear brief. Checks update as you type.');
    expect(jobLead('published', false)).toBe('Published. Changes go live when you update the posting.');
    expect(jobLead('published', true)).toBe('You have edits that aren’t published yet.');
    expect(jobLead('closed', false)).toBe('Closed. Candidates aren’t shown and reveal access ended.');
  });

  it('says what stands between the job and publishing, in the prototype’s order', () => {
    expect(publishStatus(false, false, 3)).toMatch(/Verify your company domain/);
    expect(publishStatus(true, false, 3)).toBe('Adjust the requirement emphasis before publishing.');
    expect(publishStatus(true, true, 1)).toBe('Resolve the required items before publishing.');
    expect(publishStatus(true, true, 0)).toBe('Ready to publish.');
  });

  it('shows the emphasis total and the range rule only when it is off', () => {
    expect(weightLine(100, true)).toBe('Total 100%');
    expect(weightLine(95, false)).toBe('Total 95% · must be 100% within each range');
  });

  it('maps server refusals to plain messages and never shows a raw code', () => {
    expect(jobErrorMessage({ data: 'job_not_ready' })).toBe('Resolve the required items before publishing.');
    expect(jobErrorMessage({ data: 'title_required' })).toBe('Enter a job title.');
    expect(jobErrorMessage({ data: 'company_closing' })).toBe('Your company is being closed, so jobs can’t be published.');
    expect(jobErrorMessage({ data: 'something_new' })).toBe('Something went wrong. Try again.');
    expect(jobErrorMessage(new Error('boom'))).toBe('Something went wrong. Try again.');
  });

  it('has the two close reasons and plurals', () => {
    expect(Object.keys(CLOSE_REASON_COPY)).toEqual(['filled', 'other']);
    expect(plural(1, 'reveal')).toBe('1 reveal');
    expect(plural(2, 'reveal')).toBe('2 reveals');
    expect(countLabel(3, false)).toBe('3');
    expect(countLabel(99, true)).toBe('99+');
  });

  it('explains a reopen refused while the close is still ending access', () => {
    expect(jobErrorMessage({ data: 'close_in_progress' })).toBe('This job is still closing: earlier reveals and shares are being ended. Try again in a minute.');
  });
});
