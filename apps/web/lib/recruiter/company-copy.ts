/**
 * J1: wording for the recruiter's company page (prototype company.js, "Admin & team"). Display only: every rule is
 * decided on the server, and the page shows the server's opaque codes through `companyErrorMessage`.
 */

export const COMPANY_STEPS = ['Create company', 'Verify domain', 'Operator review', 'Reveals enabled'] as const;

/** The instance mode the server reported (IN1). Display only: the server decides approval. */
export type InstanceMode = 'single' | 'multiple';

/**
 * The setup steps (company.js `coSteps`): a single-company instance has no operator review, so its company is approved
 * once its domain is verified.
 */
export const companySteps = (mode: InstanceMode): readonly string[] => mode === 'single' ? COMPANY_STEPS.filter((label) => label !== 'Operator review') : COMPANY_STEPS;

/** The prototype's company states. `unverified` covers both "verify your domain" and "verified, not yet submitted". */
export type CompanyStage = 'none' | 'unverified' | 'unreviewed' | 'needs-info' | 'approved' | 'rejected' | 'suspended';

/** The prototype's stage for the server's company record: a company is `unverified` until it is verified and submitted. */
export function companyStage(company: { verified: boolean; status: string; submittedAt: number | null } | null): CompanyStage {
  if (!company) return 'none';
  if (!company.verified || (company.status === 'unreviewed' && company.submittedAt === null)) return 'unverified';
  if (company.status === 'unreviewed' || company.status === 'needs-info' || company.status === 'approved' || company.status === 'rejected' || company.status === 'suspended') return company.status;
  return 'unverified';
}

/** Index of the current step in COMPANY_STEPS, as the prototype's coStep. */
export const STEP_INDEX: Record<CompanyStage, number> = { none: 0, unverified: 1, unreviewed: 2, 'needs-info': 2, rejected: 2, approved: 3, suspended: 3 };

/** The current step's index in `companySteps(mode)` (company.js `coStep`). */
export function stepIndex(stage: CompanyStage, mode: InstanceMode): number {
  if (mode === 'single') return stage === 'none' ? 0 : stage === 'unverified' ? 1 : 2;
  return STEP_INDEX[stage];
}

export const STAGE_BADGE: Record<CompanyStage, [label: string, tone: '' | 'warn' | 'live' | 'ok']> = {
  none: ['Not set up', ''],
  unverified: ['Verify domain', 'warn'],
  unreviewed: ['In review', 'live'],
  'needs-info': ['Needs info', 'warn'],
  approved: ['Approved', 'ok'],
  rejected: ['Not approved', 'warn'],
  suspended: ['Suspended', 'warn'],
};

export const STAGE_LEAD: Record<CompanyStage, string> = {
  none: 'Set up your company to read candidate evidence.',
  unverified: 'Verify your domain, then submit for review.',
  unreviewed: 'Under review. You can keep drafting your job.',
  'needs-info': 'The reviewer asked for more information.',
  approved: 'Approved. You can read evidence and reveal candidates.',
  rejected: 'Your company wasn’t approved.',
  suspended: 'Reveals and candidate evidence are paused.',
};

/** The page's lead line (company.js): a single-company instance never mentions a review. */
export function stageLead(stage: CompanyStage, mode: InstanceMode): string {
  if (mode === 'single' && stage === 'unverified') return 'Verify your domain to start reading evidence.';
  return STAGE_LEAD[stage];
}

/** After "Domain verified" (company.js): what verification means for approval on this instance. */
export const verifiedApproval = (mode: InstanceMode) => mode === 'single'
  ? 'This Truthboard is run for your company, so it was approved once the domain was verified.'
  : 'Company approval is a separate review by the team that runs this Truthboard.';

/** Under "Create your company" (public.js): when the company can read evidence. */
export const setupHint = (mode: InstanceMode) => mode === 'single'
  ? 'The company set up here can read evidence once its domain is verified.'
  : 'Reviewing candidate evidence needs a verified, approved company.';

/** Setup is closed on a single-company instance whose company is set up (public.js). */
export const runForMessage = (company: string) => `This Truthboard is run for ${company}. Ask one of its Admins for an invitation.`;

export const ROLE_LABEL: Record<string, string> = { admin: 'Admin', recruiter: 'Recruiter', hiring_manager: 'Hiring manager', viewer: 'Viewer' };

export type ProfileValues = { name: string; domain: string; website: string; industry: string; size: string; city: string; state: string };

/**
 * The profile form's starting values: exactly what the company gave. A missing industry, size or state stays empty,
 * so the form shows its "Select…" choice and requires one; the page never invents a value.
 */
export function profileFromCompany(company: { name: string; domain: string | null; website: string | null; industry: string | null; size: string | null; city: string | null; state: string | null }): ProfileValues {
  return { name: company.name, domain: company.domain ?? '', website: company.website ?? '', industry: company.industry ?? '', size: company.size ?? '', city: company.city ?? '', state: company.state ?? '' };
}

/** An approved or suspended company keeps its name (the server refuses a rename with `name_locked`). */
export const nameLocked = (status: string) => status === 'approved' || status === 'suspended';

/** Who wrote a review-history entry, as the company sees it. */
export const NOTE_FROM: Record<string, string> = { operator: 'Reviewer', company: 'Company', system: 'Truthboard' };

export const METHOD_LABEL: Record<string, string> = { dns_txt: 'DNS TXT', well_known: 'Well-known file' };

/** A job by its title (J2); a job not in the list (closed since) falls back to a short id. */
export const jobLabel = (id: string, jobs: readonly { id: string; title: string }[] = []) => jobs.find((job) => job.id === id)?.title || `Job ${id.slice(-6)}`;

export const dateOf = (at: number) => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

const MESSAGES: Record<string, string> = {
  forbidden: 'Sign in with a recruiter account to manage your company.',
  work_email_required: 'Sign in with a verified work email to set up a company.',
  free_email_domain: 'Use your company’s own domain. Personal email providers can’t create or join a company.',
  name_required: 'Enter a company name.',
  name_too_long: 'Keep the company name to 80 characters.',
  invalid_domain: 'Enter a domain like yourcompany.com, without https:// or a path.',
  invalid_website: 'Enter a website beginning with https://.',
  invalid_details: 'Complete the industry, size, city and state fields.',
  email_domain_mismatch: 'Use the domain in your work email.',
  domain_taken: 'Another company already verified this domain. Ask one of its Admins for an invitation.',
  name_locked: 'An approved company’s name is locked. Contact support to rename it.',
  domain_locked: 'A verified domain can’t be changed here.',
  domain_unverified: 'Verify your domain first.',
  already_verified: 'This domain is already verified.',
  check_too_soon: 'Checked a moment ago. Try again in a few seconds.',
  check_stale: 'The domain changed during the check. Check again.',
  company_rejected: 'Your company wasn’t approved, so it can’t verify a domain here.',
  published_job_required: 'Publish a job first.',
  invalid_transition: 'This step isn’t available right now. Refresh the page.',
  reply_required: 'Write a reply.',
  reply_too_long: 'Keep your reply to 2,000 characters.',
  invalid_email: 'Enter a work email address.',
  email_wrong_domain: 'Use a work email at your company’s domain.',
  invalid_role: 'Choose a role.',
  job_required: 'Choose at least one job for a hiring manager.',
  invitation_jobs_closed: 'The jobs on this invitation have closed. Ask an Admin to invite you again.',
  job_not_found: 'One of those jobs is no longer available. Refresh the page.',
  already_member: 'That person is already on the team.',
  already_invited: 'That person already has a pending invitation.',
  invite_limit: 'You have the most pending invitations you can. Cancel one to send another.',
  not_found: 'This is no longer available. Refresh the page.',
  cannot_remove_self: 'You can’t remove yourself from the team.',
  instance_has_company: 'This Truthboard is run for one company, and a company is already set up here. Ask one of its Admins for an invitation.',
  single_company_instance: 'This Truthboard is run for one company, so there’s no review step: your company is approved once its domain is verified.',
  request_failed: 'That action could not be completed. Try again.',
};

/** The documented opaque code in a backend error, matched whole, never a server detail. */
export function companyErrorCode(value: unknown): string {
  const data = (value as { data?: unknown } | null)?.data;
  if (typeof data === 'string' && data in MESSAGES) return data;
  const message = value instanceof Error ? value.message : String(value ?? '');
  for (const token of message.split(/[^a-z_]+/)) if (token in MESSAGES) return token;
  return 'request_failed';
}

/** Recruiter-facing copy for a backend error. `domain` names the company's domain where the copy needs it. */
export function companyErrorMessage(value: unknown, domain?: string | null): string {
  const code = companyErrorCode(value);
  if (code === 'email_wrong_domain' && domain) return `Use a work email at ${domain}.`;
  return MESSAGES[code]!;
}
