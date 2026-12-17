/**
 * Operator company review copy. AC1 follow-up: closed companies get their own filter, and a closed company whose
 * closure skipped a job (it failed to close it three times) is flagged until the operator closes that job.
 */
export type CompanyStatus = 'unreviewed' | 'approved' | 'rejected' | 'needs-info' | 'suspended' | 'closed';

export const STATUS_FILTERS: ReadonlyArray<readonly [CompanyStatus, string]> = [
  ['unreviewed', 'Needs review'],
  ['approved', 'Approved'],
  ['rejected', 'Rejected'],
  ['needs-info', 'Needs info'],
  ['suspended', 'Suspended'],
  ['closed', 'Closed'],
];

export const STATUS_LABEL: Record<CompanyStatus, string> = {
  unreviewed: 'Needs review', approved: 'Approved', rejected: 'Rejected',
  'needs-info': 'Needs info', suspended: 'Suspended', closed: 'Closed',
};

/** The flag on a closed company that still has published jobs; null when there is nothing to do. */
export function jobsLeftOpenText(count: number | null): string | null {
  if (count === null || count <= 0) return null;
  return `${count} job${count === 1 ? '' : 's'} still open after closing`;
}
