/**
 * I1: wording for the job invite, its source and referral links, the public invite page and the candidate's invite
 * banner (prototype invite.js and sources.js). Wording only: whether an invite is open, the counts, which counts are
 * hidden and whether a candidate may share all come from the server.
 */

export const SMALL_COUNT_MIN = 3;

/** The kinds of tagged link a recruiter can add (prototype `SRC_KINDS`, without the plain ATS link). */
export const SOURCE_KIND_OPTIONS: readonly (readonly [string, string])[] = [
  ['board', 'Job board posting'],
  ['careers', 'Careers page'],
  ['event', 'Event'],
];

const MESSAGES: Record<string, string> = {
  invite_inactive: 'This invite isn’t active. The job may have closed, or the company isn’t approved.',
  label_too_long: 'Keep the name to 60 characters.',
  label_characters: 'Use plain letters, numbers and punctuation in the name.',
  label_link: 'Leave links out of the name.',
  source_limit: 'You’ve reached 20 links for this job. Remove an unused one first.',
  link_used: 'This link has been used, so it can’t be removed.',
  name_missing: 'Enter the name to show.',
  name_too_long: 'Keep the name to 60 characters.',
  name_characters: 'Use plain letters, numbers and punctuation in the name.',
  name_link: 'Leave links out of the name.',
  emails_missing: 'Paste at least one email address.',
  emails_too_many: 'Send to 200 addresses or fewer at a time.',
  sharing_choices_needed: 'Confirm your sharing choices first.',
  no_approved_sample: 'Approve at least one sample first. Only approved samples are shared.',
  invalid_request: 'That didn’t work. Refresh the page and try again.',
  forbidden: 'You can’t do that for this job.',
};

/** The code a server refusal carries: a plain string, or `{ code }` (the email list and rate limits). */
export function inviteErrorCode(cause: unknown): string | null {
  const data = (cause as { data?: unknown } | null)?.data;
  if (typeof data === 'string') return data;
  if (data && typeof data === 'object' && typeof (data as { code?: unknown }).code === 'string') return (data as { code: string }).code;
  return null;
}

const listed = (ns: readonly number[]) => (ns.length < 2 ? `${ns[0]}` : `${ns.slice(0, -1).join(', ')} and ${ns[ns.length - 1]}`);

/** The server names bad entries only by position and count (never the pasted text), so the message does too. */
function emailsInvalidMessage(data: { positions?: unknown; badCount?: unknown } | undefined): string {
  const positions = Array.isArray(data?.positions) ? data.positions.filter((n): n is number => Number.isInteger(n) && n > 0).slice(0, 3) : [];
  const count = Number.isInteger(data?.badCount) ? (data!.badCount as number) : 0;
  if (!positions.length || count < positions.length) return 'Check the email addresses.';
  if (count === 1) return `Entry ${positions[0]} in your list doesn’t look like an email address.`;
  if (count === positions.length) return `Entries ${listed(positions)} in your list don’t look like email addresses.`;
  return `${count} entries in your list don’t look like email addresses, starting with entries ${listed(positions)}.`;
}

/** A plain message for a refusal; never a raw code or server detail. */
export function inviteErrorMessage(cause: unknown): string {
  const code = inviteErrorCode(cause);
  const data = (cause as { data?: unknown } | null)?.data as { positions?: unknown; badCount?: unknown; message?: unknown } | undefined;
  if (code === 'emails_invalid') return emailsInvalidMessage(data);
  if (code === 'rate_limited') return typeof data?.message === 'string' ? data.message : 'Too many attempts. Try again later.';
  return (code && MESSAGES[code]) || 'Something went wrong. Try again.';
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** A shared count as shown: null while hidden; "at least N" once the server stopped counting (`sharedMore`). */
export function sharedFigure(shared: number | null, more: boolean | undefined): string | null {
  if (shared === null) return null;
  return more ? `at least ${shared}` : `${shared}`;
}

/** A link's counts line in the dialog (prototype `srcLinksBlock`); `shared: null` is a hidden small count. */
export function linkCounts(row: { opened: number; started: number; shared: number | null; sharedMore?: boolean }): string {
  const shared = sharedFigure(row.shared, row.sharedMore);
  return `${row.opened} opened · ${row.started} started · ${shared === null ? 'shared hidden' : `${shared} shared`}`;
}

/** The referrer's own counts (prototype `refBlock`), from the server's `referrerView`. */
export function referrerCounts(view: { ready: false } | { ready: true; opened: number; started: number; shared: number | null }, more = false): string {
  if (!view.ready) return `Counts appear once ${SMALL_COUNT_MIN} or more people open your link, so no one’s choice can be singled out.`;
  const figure = sharedFigure(view.shared, more);
  const shared = figure === null ? `Shared shows at ${SMALL_COUNT_MIN} starts` : `${figure} shared`;
  return `${view.opened} opened · ${view.started} started · ${shared}`;
}

/** Under the totals: opened is counted per browser, so it is a rough measure (it can run high). */
export const OPENED_NOTE = 'Opened counts browsers, not people, so treat it as a rough number. Started and shared count people.';

export const HIDDEN_NOTE = `Shared is hidden where fewer than ${SMALL_COUNT_MIN} people started, so a number can’t point to one person. The total shows once ${SMALL_COUNT_MIN} have started and no link’s shared count is hidden.`;

/** The pay line on the invite page (prototype `invitePayLine` and `payText`). */
export function payText(pay: { min: number | null; max: number | null; period: 'year' | 'hour' }): string | null {
  if (pay.min === null || pay.max === null) return null;
  const money = (n: number) => `$${n.toLocaleString('en-US')}`;
  return `${money(pay.min)} to ${money(pay.max)} ${pay.period === 'hour' ? 'an hour' : 'a year'} (USD)`;
}

/** The candidate's banner for one invite (prototype `inviteBanner`). */
export function bannerCopy(invite: { company: string; jobTitle: string; open: boolean; shared: boolean; shareProblem: string | null }): { title: string; text: string } {
  const { company, jobTitle } = invite;
  if (!invite.open) return { title: `${company}’s invite for ${jobTitle} has ended`, text: 'The job closed, so nothing more is shared with it.' };
  if (invite.shared) return { title: `Shared with ${company} for ${jobTitle}`, text: 'They read your work first. Your name stays hidden unless they choose Interested.' };
  const ready = invite.shareProblem === null;
  const why = ready ? 'Share your approved samples with this job when you’re ready.'
    : invite.shareProblem === 'sharing_choices_needed' ? 'Confirm your sharing choices and approve at least one sample first.'
      : 'Approve at least one sample first. Only approved samples are shared.';
  return { title: `${company} asked to see your work for ${jobTitle}`, text: `${why} Optional: your application continues either way.` };
}
