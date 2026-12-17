/** Operator company review copy (contract only: filled in by the implementation commit). */
export type CompanyStatus = 'unreviewed' | 'approved' | 'rejected' | 'needs-info' | 'suspended' | 'closed';
export const STATUS_FILTERS: ReadonlyArray<readonly [CompanyStatus, string]> = [];
export const STATUS_LABEL: Record<CompanyStatus, string> = { unreviewed: '', approved: '', rejected: '', 'needs-info': '', suspended: '', closed: '' };
export function jobsLeftOpenText(_count: number | null): string | null {
  return null;
}
