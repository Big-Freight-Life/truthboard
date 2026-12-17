/**
 * RC1: the wording of the policy pages (prototype claims.js): the update page a person sees before continuing, the
 * operator's Policies section and the privacy lines in Activity. The server decides every rule; these only describe
 * its answers. Operator-neutral, and no pricing, pilot or billing text.
 */

export type PolicyKind = 'candidate' | 'employer';

/** Each policy's title and who accepts it (claims.js `POL_AUD`). Core `POLICY_TITLE` matches; a test checks. */
export const POLICY_COPY: Record<PolicyKind, readonly [title: string, audience: string]> = {
  candidate: ['Privacy notice and candidate terms', 'Candidates'],
  employer: ['Employer terms', 'Employer users'],
};

/** A calendar date (YYYY-MM-DD) as "Jan 5, 2027"; anything else as given. */
export function policyDay(iso: string): string {
  const day = new Date(`${iso}T12:00:00`);
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && Number.isFinite(day.getTime())
    ? day.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : iso;
}

/** The update page's heading and lead line. */
export const updateHeading = (kind: PolicyKind) => `We updated the ${POLICY_COPY[kind][0].toLowerCase()}`;
export const updateLead = (version: string, effective: string) => `Version ${version}${effective ? `, effective ${policyDay(effective)}` : ''}. Accept to continue.`;

/** The operator's list line for a policy's current version, or that none is published yet. */
export function currentLine(kind: PolicyKind, current: { version: string; effective: string } | null): string {
  const who = POLICY_COPY[kind][1];
  return current ? `${who} · v${current.version} · effective ${policyDay(current.effective)}` : `${who} · No version published yet. Nobody is asked until you publish one.`;
}

export const POLICY_PAGE_COPY = {
  accept: 'Accept and continue',
  accepted: 'Accepted. Thanks.',
  whatChanged: 'What changed',
  candidateWayOut: 'Don’t agree? You can download your data. Account deletion is not available yet.',
  // Not the prototype's "An Admin can close the company account in Settings → Data": that page (AC1) is behind this
  // same policy gate, so an Admin who hasn't accepted can't reach it.
  employerWayOut: 'Don’t agree? Sign out, and contact the team that runs this Truthboard from Support.',
  publishIntro: 'Publish a new version. People who accepted an older one are asked again before they continue.',
  publishHint: 'Shown to people before they accept.',
  published: 'Published. People are asked to accept it before they continue.',
} as const;

/** Activity lines (claims.js `acceptPolicy` and `noteGpc`). */
export const acceptedLine = (kind: PolicyKind, version: string) => kind === 'candidate' ? `Accepted the privacy notice and candidate terms v${version}` : `Accepted the employer terms v${version}`;
export const GPC_LINE = 'Global Privacy Control signal recorded: opted out of selling and sharing';

const MESSAGES: Record<string, string> = {
  invalid_kind: 'Choose which policy changed.',
  invalid_version: 'Use a version number like 1.1.',
  summary_too_short: 'Say what changed, so people can decide.',
  summary_too_long: 'Keep the summary to 400 characters.',
  invalid_effective_date: 'Choose the date it takes effect.',
  policy_version_changed: 'A newer version was just published. Read it before you accept.',
  no_policy: 'There’s nothing to accept right now.',
  wrong_policy: 'This isn’t your policy to accept.',
  forbidden: 'Sign in to continue.',
  request_failed: 'That action could not be completed. Try again.',
};

/** A documented code: an own key of the messages (never `constructor` and the like), or the one with a version in it. */
const known = (code: string) => Object.hasOwn(MESSAGES, code) || code === 'version_not_after_current';

/** The documented opaque code in a backend error, matched whole, never a server detail. */
export function policyErrorCode(value: unknown): string {
  const data = (value as { data?: unknown } | null)?.data;
  if (typeof data === 'string' && known(data)) return data;
  const message = value instanceof Error ? value.message : String(value ?? '');
  for (const token of message.split(/[^a-z_]+/)) if (known(token)) return token;
  return 'request_failed';
}

/** The message for an error; "Use a version after X." names the current version the page showed. */
export function policyErrorMessage(value: unknown, currentVersion: string | null = null): string {
  const code = policyErrorCode(value);
  if (code === 'version_not_after_current') return currentVersion ? `Use a version after ${currentVersion}.` : 'Use a later version number.';
  return MESSAGES[code]!;
}
