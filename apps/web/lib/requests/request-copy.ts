/**
 * Q1: copy for the Requests pages, from the prototype (requisitions.js). Wording only: every rule (who may act, what
 * blocks sending, what a decision needs) comes from the server.
 */

export type RequestStatus = 'draft' | 'submitted' | 'changes' | 'approved' | 'declined' | 'withdrawn';
export type HistoryAction = 'started' | 'submitted' | 'resubmitted' | 'approved' | 'changes' | 'declined' | 'withdrawn' | 'restarted_from' | 'restarted_as';

/** The status badge (prototype `RQ_STATES`). */
export const REQUEST_BADGE: Record<RequestStatus, readonly [string, string]> = {
  draft: ['Draft', ''],
  submitted: ['Waiting for approval', 'live'],
  changes: ['Changes requested', 'warn'],
  approved: ['Approved', 'ok'],
  declined: ['Declined', ''],
  withdrawn: ['Withdrawn', ''],
};

/** What a history entry says (prototype `rqLog` actions). `from` is the title of the request a draft was started from. */
export function historyText(action: HistoryAction, from: string | null): string {
  switch (action) {
    case 'started': return 'Started a draft';
    case 'submitted': return 'Submitted for approval';
    case 'resubmitted': return 'Resubmitted with changes';
    case 'approved': return 'Approved · draft job created';
    case 'changes': return 'Asked for changes';
    case 'declined': return 'Declined';
    case 'withdrawn': return 'Withdrawn';
    case 'restarted_from': return from ? `Started again from “${from}”` : 'Started again from an earlier request';
    case 'restarted_as': return 'Started again as a new draft';
  }
}

export const MANAGER_LEAD = 'Ask for a role. An Admin approves it.';
export const QUEUE_LEAD = 'Roles your hiring managers asked for.';

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "Mar 1, 2027" for a YYYY-MM-DD start date, or "" (prototype `rqStart`). */
export function startLabel(start: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(start);
  if (!m) return '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

/** A list row's second line: "2 openings · from Mar 1, 2027". */
export function rowLine(headcount: number | null, start: string): string {
  const from = startLabel(start);
  return `${plural(headcount ?? 0, 'opening')}${from ? ` · from ${from}` : ''}`;
}

export const whenLabel = (at: number) => new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** The queue's tabs (prototype `recruiterRqPage`): Waiting (sent, not yet decided) and All. */
export function queueTabs(statuses: readonly RequestStatus[]): { id: 'open' | 'all'; label: string; count: number }[] {
  return [
    { id: 'open', label: 'Waiting', count: statuses.filter((s) => s === 'submitted').length },
    { id: 'all', label: 'All', count: statuses.length },
  ];
}

const MESSAGES: Record<string, string> = {
  forbidden: 'You can’t do that on this request.',
  request_state: 'This request has moved on. Refresh to see where it is.',
  title_too_long: 'Keep the title to 120 characters.',
  reason_too_long: 'Keep the reason to 600 characters.',
  headcount_invalid: 'Enter a whole number of one or more openings.',
  start_invalid: 'Choose a target start date.',
  location_invalid: 'Choose a U.S. state or territory.',
  city_too_long: 'Keep the city to 80 characters.',
  pay_invalid: 'Enter pay as whole dollars.',
  pay_period_invalid: 'Choose a pay period.',
  too_many_suggestions: 'Suggest up to four of your own requirements.',
  suggestion_too_long: 'Keep each requirement’s name to 60 characters and its evidence line to 160.',
};

/** The message for a refused request call; never the raw error. */
export function requestErrorMessage(cause: unknown): string {
  const data = (cause as { data?: unknown } | null)?.data;
  const code = typeof data === 'string' ? data : null;
  return (code && Object.hasOwn(MESSAGES, code) && MESSAGES[code]) || 'Something went wrong. Try again.';
}

/** Why no one can decide a request (server `RequestBlocker`), and where an Admin fixes it. */
export const BLOCKER_NOTE: Record<'approver_wrote_it', { text: string; link: string; href: string }> = {
  approver_wrote_it: {
    text: 'The named approver wrote this request, so no one can decide it. An Admin can change the approver in Settings.',
    link: 'Change the approver',
    href: '/recruiter/settings/approvals',
  },
};
