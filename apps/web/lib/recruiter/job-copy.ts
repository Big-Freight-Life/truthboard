/**
 * J2: copy for the Jobs list and the job editor, from the prototype (jobs.js, requirements.js, app.js). Wording only:
 * every rule (findings, bounds, keys, what may publish) comes from the server.
 */

export type JobStatus = 'draft' | 'published' | 'closed';

/** The status badge (prototype `jobStatus` and its badge tone). */
export const STATUS_BADGE: Record<JobStatus, readonly [string, string]> = {
  draft: ['Draft', 'warn'],
  published: ['Published', 'ok'],
  closed: ['Closed', ''],
};

/** The page lead under "Job" (prototype jobPage). */
export function jobLead(status: JobStatus, dirty: boolean): string {
  if (status === 'closed') return 'Closed. Candidates aren’t shown and reveal access ended.';
  if (status === 'published') return dirty ? 'You have edits that aren’t published yet.' : 'Published. Changes go live when you update the posting.';
  return 'Write a clear brief. Checks update as you type.';
}

/** The line above the publish button (prototype paintJob). */
export function publishStatus(canPublish: boolean, weightsOk: boolean, mustFix: number): string {
  if (!canPublish) return 'Verify your company domain and get approved before publishing.';
  if (!weightsOk) return 'Adjust the requirement emphasis before publishing.';
  if (mustFix > 0) return 'Resolve the required items before publishing.';
  return 'Ready to publish.';
}

export const CLOSE_REASON_COPY: Record<'filled' | 'other', readonly [string, string]> = {
  filled: ['The role was filled', 'Everyone who shared work for this job is told the role was filled, whether or not you revealed them.'],
  other: ['Closing for another reason', 'Everyone who shared work for this job is told the role was closed.'],
};

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** A capped count from the server: "99+" when there are more. */
export const countLabel = (n: number, more: boolean) => `${n}${more ? '+' : ''}`;

export const dateOf = (at: number) => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** "Total 95% · must be 100% within each range" (prototype weight status). */
export function weightLine(total: number, ok: boolean): string {
  return `Total ${total}%${ok ? '' : ' · must be 100% within each range'}`;
}

export const NOT_ASSESSED = 'Not assessed yet';
export const OWN_TAG = 'Your requirement · not yet audited';

const MESSAGES: Record<string, string> = {
  title_required: 'Enter a job title.',
  title_too_long: 'Keep the job title to 120 characters.',
  description_too_long: 'Keep the description to 5,000 characters.',
  location_invalid: 'Choose a U.S. state or territory.',
  city_too_long: 'Keep the city to 80 characters.',
  employment_type_invalid: 'Choose an employment type.',
  work_mode_invalid: 'Choose a work arrangement.',
  pay_period_invalid: 'Choose a pay period.',
  pay_invalid: 'Enter pay as whole dollars.',
  openings_invalid: 'Enter a whole number of one or more openings.',
  min_samples_invalid: 'Choose from 1 to 4 approved samples.',
  core_requirements: 'The four core requirements stay on every job.',
  too_many_requirements: 'Keep it to 4 of your own requirements.',
  requirement_too_long: 'Keep a requirement’s name to 60 characters and its evidence line to 160.',
  weight_invalid: 'Enter each emphasis as a whole percent from 0 to 100.',
  justification_too_long: 'Keep a justification to 300 characters.',
  justification_not_quoted: 'A justification must quote the job description word for word.',
  job_not_ready: 'Resolve the required items before publishing.',
  company_closing: 'Your company is being closed, so jobs can’t be published.',
  job_closed: 'This job is closed. Reopen it as a draft to edit it.',
  close_in_progress: 'This job is still closing: earlier reveals and shares are being ended. Try again in a minute.',
  invalid_transition: 'That isn’t possible for this job right now. Refresh the page.',
  forbidden: 'You can’t do that for this job.',
};

/** The error code a server refusal carries (ConvexError data), or null. */
export function jobErrorCode(cause: unknown): string | null {
  const data = (cause as { data?: unknown } | null)?.data;
  return typeof data === 'string' ? data : null;
}

export function jobErrorMessage(cause: unknown): string {
  const code = jobErrorCode(cause);
  return (code && MESSAGES[code]) || 'Something went wrong. Try again.';
}
