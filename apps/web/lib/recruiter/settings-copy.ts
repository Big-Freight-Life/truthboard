/**
 * E1: wording for company settings (prototype settings.js). Display only: the server decides every rule and returns
 * opaque codes, which `settingsErrorMessage` turns into the prototype's sentences.
 */
import { SUBJECT_MAX, INTRO_MAX, TEMPLATES, otherPlaceholder, timeZoneLabel, type TemplateKind } from '@truthboard/core';
import { ROLE_LABEL } from './company-copy';

/**
 * The settings tabs E1 and AC1 build, in the prototype's order (Security after Approvals, Data after Records). Reminders
 * (EN1) and Records (CP2) arrive with their slices.
 */
export const SETTINGS_TABS = [
  ['roles', 'Roles and permissions'],
  ['approvals', 'Approvals'],
  ['security', 'Security'],
  ['templates', 'Notification templates'],
  ['defaults', 'Company defaults'],
  ['audit', 'Audit log'],
  ['data', 'Data'],
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number][0];

export const isSettingsTab = (value: string): value is SettingsTab => SETTINGS_TABS.some(([id]) => id === value);
export const settingsTabTitle = (tab: SettingsTab): string => SETTINGS_TABS.find(([id]) => id === tab)![1];

/** Each right in Z1's `RIGHT_NAMES`, as the roles matrix names it. The copy test checks every right has a label. */
export const RIGHT_LABEL: Readonly<Record<string, string>> = Object.freeze({
  readEvidence: 'Read evidence',
  reveal: 'Reveal identity',
  share: 'Share with a hiring manager',
  comment: 'Comment on evidence',
  giveInterviewFeedback: 'Give interview feedback',
  readInterviewFeedback: 'Read interview feedback',
  writeJobRequests: 'Request a new job',
  readJobRequests: 'Read job requests',
  approveJobRequests: 'Approve job requests',
  manageJobs: 'Manage jobs',
  seeJobResults: 'See results',
  seeResultsSummary: 'See the results summary',
  seeInviteTallies: 'See invite totals',
  seeOwnReferralCounts: 'See their own referral counts',
  manageSettings: 'Manage settings',
  handleCandidateRequests: 'Handle candidate requests',
  rateCandidates: 'Rate candidates',
  answerDataRequests: 'Answer data requests',
  manageWritingStyle: 'Manage writing style',
  manageBranding: 'Manage branding',
  manageEmail: 'Manage email',
});

/** A matrix cell: its words and its tone (prototype `permCell`: yes, some, no). */
export const RIGHT_VALUE: Readonly<Record<string, readonly [label: string, tone: 'yes' | 'some' | 'no']>> = Object.freeze({
  yes: ['Yes', 'yes'],
  shared: ['Shared with them', 'some'],
  own: ['Their own', 'some'],
  assignedRound: ['Rounds they’re assigned to', 'some'],
  assignedJob: ['Jobs they’re assigned to', 'some'],
  no: ['No', 'no'],
});

export const roleLabel = (role: string): string => ROLE_LABEL[role] ?? role;

export const TEMPLATE_NAME = (kind: TemplateKind): string => TEMPLATES[kind].name;

/** The template preview's {link}: the real link is made at send time. */
export const PREVIEW_LINK = 'The invite link appears here.';
export const PREVIEW_JOB = 'Your job';

const MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  forbidden: 'Only Admins can change settings.',
  approver_invalid: 'Choose any Admin or an active Admin.',
  second_ok_needs_two: 'A second OK needs at least two Admins or Recruiters on the team.',
  template_kind_invalid: 'Choose a template.',
  subject_missing: 'Add a subject.',
  intro_missing: 'Add an intro.',
  subject_line_break: 'Keep the subject on one line.',
  template_characters: 'Remove hidden, control or combining characters, such as zero-width spaces, direction marks or emoji variation selectors.',
  subject_too_long: `Keep the subject to ${SUBJECT_MAX} characters.`,
  intro_too_long: `Keep the intro to ${INTRO_MAX} characters.`,
  template_link: 'Leave out links. Truthboard adds the invite link. Text such as “e.g.” or “Node.js” also counts as a link here, so rephrase it.',
  template_required_wording: 'Taking part is optional. Remove wording that says it’s required.',
  template_placeholder: 'Use only {job} and {company}.',
  min_samples_invalid: 'Choose 1 to 4 samples.',
  // AC1: Settings → Security and Settings → Data.
  session_length_invalid: 'Choose a session length.',
  domain_unverified: 'Verify your domain before limiting sign-in to it.',
  admin_must_meet_policy: 'You don’t meet this policy yourself yet. Set it up in Your account first, so your company keeps an Admin who can sign in.',
  export_required: 'Export your company data first. An export from the last 30 days is needed.',
  name_mismatch: 'Type your company’s name exactly to confirm.',
  closure_scheduled: 'Closure is already scheduled.',
  closure_not_scheduled: 'No closure is scheduled.',
  closure_started: 'Closing has started, so it can’t be cancelled.',
  company_suspended: 'A suspended company can’t be closed here. Contact the team that runs this Truthboard.',
  time_zone_invalid: 'Choose a U.S. time zone.',
  unknown: 'That didn’t save. Try again.',
});

export function settingsErrorCode(value: unknown): string {
  const data = (value as { data?: unknown } | null)?.data;
  if (typeof data === 'string' && data in MESSAGES) return data;
  const message = value instanceof Error ? value.message : String(value ?? '');
  for (const token of message.split(/[^a-z_]+/)) if (token in MESSAGES) return token;
  return 'unknown';
}

/** The sentence for a refused save. A refused placeholder is named, from the text the Admin typed. */
export function settingsErrorMessage(value: unknown, typed?: { subject: string; intro: string }): string {
  const data = (value as { data?: unknown } | null)?.data as { code?: unknown; message?: unknown } | undefined;
  if (data && typeof data === 'object' && data.code === 'rate_limited') {
    return typeof data.message === 'string' ? data.message : 'Too many attempts. Try again later.';
  }
  const code = settingsErrorCode(value);
  if (code === 'template_placeholder' && typed) {
    const token = otherPlaceholder(`${typed.subject} ${typed.intro}`);
    if (token) return `${token} isn’t available here. Use {job} or {company}.`;
  }
  return MESSAGES[code]!;
}

export type AuditChange = { field: string; from: string; to: string };
export type AuditEntryText = { area: string; action: string; changes: readonly AuditChange[] };

const change = (changes: readonly AuditChange[], field: string) => changes.find((c) => c.field === field);
const templateKindOf = (field: string): TemplateKind | null => {
  const kind = field.split('.')[0];
  return kind === 'invite' || kind === 'referral' || kind === 'update' ? kind : null;
};
const STATUS_HEADLINE: Readonly<Record<string, string>> = Object.freeze({
  approved: 'The company was approved',
  rejected: 'The company was not approved',
  'needs-info': 'The operator asked for more information',
});
const PROFILE_FIELD: Readonly<Record<string, string>> = Object.freeze({
  name: 'name', domain: 'domain', website: 'website', industry: 'industry', size: 'size', city: 'city', state: 'state',
});

/** The audit log's headline for one entry, as the prototype's activity text. Unknown actions get a plain line. */
export function auditHeadline(entry: AuditEntryText): string {
  const { action, changes } = entry;
  switch (action) {
    case 'approver.named': return `Job requests are now approved by ${change(changes, 'jobRequestApprover')?.to ?? 'a named Admin'}`;
    case 'approver.any': return 'Job requests are now approved by any Admin';
    case 'approver.cleared': return `Any Admin now approves job requests: ${change(changes, 'jobRequestApprover')?.from ?? 'the named Admin'} left the team`;
    case 'secondOk.on': return 'Turned on a second OK for reveals';
    case 'secondOk.off': return 'Turned off the second OK for reveals';
    case 'template.saved': {
      const kind = templateKindOf(changes[0]?.field ?? '');
      const parts = changes.map((c) => c.field.split('.')[1]).filter((p): p is string => p === 'subject' || p === 'intro');
      return kind ? `Edited the ${TEMPLATE_NAME(kind).toLowerCase()} ${parts.join(' and ')}` : 'Edited a message template';
    }
    case 'template.reset': {
      const kind = templateKindOf(changes[0]?.field ?? '');
      return kind ? `Restored the default ${TEMPLATE_NAME(kind).toLowerCase()}` : 'Restored a default message template';
    }
    case 'defaults.changed': {
      const notes: string[] = [];
      const min = change(changes, 'minSamples');
      const zone = change(changes, 'timeZone');
      if (min) notes.push(`enough evidence from ${min.from} to ${min.to} samples for new jobs`);
      if (zone) notes.push(`time zone from ${timeZoneLabel(zone.from)} to ${timeZoneLabel(zone.to)}`);
      return `Changed company defaults: ${notes.join('; ')}`;
    }
    case 'company.created': return 'Created the company';
    case 'company.profile': {
      const fields = changes.map((c) => PROFILE_FIELD[c.field]).filter(Boolean);
      return fields.length ? `Edited the company ${fields.join(', ')}` : 'Edited the company profile';
    }
    case 'company.domain.verified': return `Verified ${change(changes, 'domain')?.to ?? 'the company domain'}`;
    case 'company.domain.released': return `Released the unverified claim on ${change(changes, 'domain')?.from ?? 'the domain'}: another company verified it`;
    case 'company.review.submit': return 'Submitted the company for review';
    case 'company.review.reply': return 'Replied to the operator';
    case 'company.suspended': return 'The company was suspended';
    case 'company.reinstated': return 'The company was reinstated';
    case 'team.invited': return `Invited ${change(changes, 'member')?.to ?? 'a teammate'} as ${roleLabel(change(changes, 'role')?.to ?? '')}`;
    case 'team.invite.cancelled': return `Cancelled the invitation to ${change(changes, 'member')?.from ?? 'a teammate'}`;
    case 'team.joined': return `${change(changes, 'member')?.to ?? 'A teammate'} joined as ${roleLabel(change(changes, 'role')?.to ?? '')}`;
    case 'team.removed': return `Removed ${change(changes, 'member')?.from ?? 'a teammate'} from the team`;
    // AC1: security changes, from Your account, Settings → Security and Settings → Data.
    case 'account.name_changed': return 'Changed their name';
    case 'account.session_signed_out': return 'Signed out of one of their sessions';
    case 'account.other_sessions_signed_out': return 'Signed out of their other sessions';
    case 'account.passkey_removed': return 'Removed a passkey';
    case 'account.google_disconnected': return 'Disconnected Google sign-in';
    case 'account.two_step_off': return 'Turned off two-step verification';
    case 'account.email_updated': return `Changed their work email to ${change(changes, 'email')?.to ?? 'a new address'}`;
    case 'security.policy_changed': return `Changed the security policy: ${changes.map(policyNote).join('; ')}`;
    case 'data.company_exported': return 'Exported company data';
    case 'data.closure_scheduled': return 'Scheduled the company closure';
    case 'data.closure_cancelled': return 'Cancelled the company closure';
    case 'data.closure_started': return 'Started closing the company';
    case 'data.closure_job_skipped': return 'Skipped a job the closure couldn’t close';
    case 'data.closure_job_closed': return 'Truthboard closed a job the closure left open';
    case 'data.closure_ran': return `Closed the company: ${change(changes, 'jobsClosed')?.to ?? '0'} published jobs closed`;
    default:
      if (action.startsWith('company.review.')) return STATUS_HEADLINE[action.slice('company.review.'.length)] ?? 'The company’s review status changed';
      return 'Changed a setting';
  }
}

const SESSION_LABEL: Readonly<Record<string, string>> = Object.freeze({ '8': '8 hours', '24': '1 day', '168': '7 days', '720': '30 days' });
/** A session length, as Settings → Security names it. */
export const sessionLengthLabel = (hours: number | string): string => SESSION_LABEL[String(hours)] ?? `${hours} hours`;

/** One changed policy field, as the prototype's audit note words it. */
function policyNote(c: AuditChange): string {
  if (c.field === 'requireTwoStep') return c.to === 'true' ? 'two-step verification required for everyone who can reveal' : 'two-step verification no longer required';
  if (c.field === 'sessionHours') return `session length from ${sessionLengthLabel(c.from)} to ${sessionLengthLabel(c.to)}`;
  if (c.field === 'domainOnly') return c.to === 'true' ? 'sign-in only from the verified domain' : 'sign-in no longer limited to the verified domain';
  return 'a setting changed';
}

/** Who made a change: a teammate's work email (or "You"), or Truthboard for an operator or the system. */
export function auditActor(actor: { kind: 'member'; email: string | null; you: boolean } | { kind: 'truthboard' }): string {
  if (actor.kind === 'truthboard') return 'Truthboard';
  if (actor.email) return actor.email;
  return actor.you ? 'You' : 'A former teammate';
}

/** A short detail line for template saves (the new subject), as the prototype's note. */
export function auditNote(entry: AuditEntryText): string | null {
  if (entry.action !== 'template.saved') return null;
  const subject = entry.changes.find((c) => c.field.endsWith('.subject'));
  return subject ? `Subject: ${subject.to}` : null;
}
