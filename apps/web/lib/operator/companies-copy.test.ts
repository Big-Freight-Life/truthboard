import { describe, expect, it } from 'vitest';
import { STATUS_FILTERS, STATUS_LABEL, jobsLeftOpenText } from './companies-copy';
import { operatorErrorMessage } from './error-code';

describe('operator company review copy (AC1 follow-up)', () => {
  it('keeps the existing filters and adds Closed last', () => {
    expect(STATUS_FILTERS.map(([status]) => status)).toEqual(['unreviewed', 'approved', 'rejected', 'needs-info', 'suspended', 'closed']);
    expect(STATUS_LABEL.closed).toBe('Closed');
  });

  it('flags a closed company that still has published jobs, and says nothing when none are left', () => {
    expect(jobsLeftOpenText(null)).toBeNull();
    expect(jobsLeftOpenText(0)).toBeNull();
    expect(jobsLeftOpenText(1)).toBe('1 job still open after closing');
    expect(jobsLeftOpenText(3)).toBe('3 jobs still open after closing');
  });

  it('passes the close refusals through as their codes', () => {
    expect(operatorErrorMessage(new Error('[CONVEX M] Uncaught ConvexError: invalid_transition'))).toBe('invalid_transition');
    expect(operatorErrorMessage(new Error('reason_required'))).toBe('reason_required');
  });
});
