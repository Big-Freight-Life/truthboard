/**
 * AC1: the words for Your account and for the Security and Data settings tabs (prototype accounts.js). The server
 * refuses with opaque codes, which `accountErrorMessage` turns into the prototype's sentences. No business rule here:
 * what a person may change is decided in convex/authz.
 */
import { ACCOUNT_NAME_MAX } from '@truthboard/core';
import { sessionLengthLabel } from './settings-copy';

export { sessionLengthLabel };

/** The session lengths an Admin can choose (Settings → Security), in the prototype's order. */
export const SESSION_LENGTHS = [8, 24, 168, 720] as const;

const MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  forbidden: 'This change isn’t available to your account.',
  name_required: 'Add your name.',
  name_too_long: `Keep your name to ${ACCOUNT_NAME_MAX} characters.`,
  name_characters: 'Remove hidden or control characters from your name.',
  use_sign_out: 'To end this session, use Sign out in the account menu.',
  session_not_found: 'That session has already ended.',
  passkey_not_found: 'That passkey was already removed.',
  invalid_passkey: 'That passkey was already removed.',
  two_step_required: 'Your company requires two-step verification for everyone who can reveal, so it stays on.',
  email_not_verified: 'Sign in with your work email first, so it can be confirmed.',
  last_admin: 'You’re the only Admin who meets your company’s security policy, so your email has to stay at its verified domain.',
  unknown: 'That didn’t save. Try again.',
});

export function accountErrorMessage(value: unknown): string {
  const data = (value as { data?: unknown } | null)?.data;
  if (typeof data === 'string' && data in MESSAGES) return MESSAGES[data]!;
  const message = value instanceof Error ? value.message : String(value ?? '');
  for (const token of message.split(/[^a-z_]+/)) if (token in MESSAGES) return MESSAGES[token]!;
  return MESSAGES.unknown!;
}

/**
 * (AC1 follow-up) Under the gaps list: it reads each teammate's work email on record, but domain-only is a sign-in
 * rule, so access is decided by the email each session signed in with.
 */
export const GAPS_EMAIL_HINT = 'This list checks each teammate’s work email on record. Access checks the email each session signed in with, so the two can differ.';

/** Why a teammate doesn't meet the security policy, as the prototype's gap list words it (from their email on record). */
export function gapText(gap: 'two_step_off' | 'email_off_domain', domain: string | null): string {
  return gap === 'two_step_off' ? 'Two-step verification is off' : `Email isn’t at ${domain ?? 'the verified domain'}`;
}

/**
 * Your account's own version. Domain-only is a sign-in rule: the server checks the email this session signed in with,
 * so the fix is to sign in again with an email at the domain.
 */
export function ownGapText(gap: 'two_step_off' | 'email_off_domain', domain: string | null): string {
  return gap === 'two_step_off'
    ? 'Two-step verification is off'
    : `you signed in with an email that isn’t at ${domain ?? 'the verified domain'}, so sign in again with your ${domain ?? 'company'} email`;
}

type LogKind =
  | 'name_changed'
  | 'session_signed_out'
  | 'other_sessions_signed_out'
  | 'passkey_removed'
  | 'google_disconnected'
  | 'two_step_off'
  | 'email_updated'
  | 'policy_changed'
  | 'company_exported'
  | 'closure_scheduled'
  | 'closure_cancelled';

/** One line of the person's Recent security activity. `detail` is display text only (a device, a passkey's name, a count). */
export function securityLogText(kind: LogKind, detail: string | null): string {
  switch (kind) {
    case 'name_changed': return 'Changed your name';
    case 'session_signed_out': return detail ? `Signed out of ${detail}` : 'Signed out of a session';
    case 'other_sessions_signed_out': return detail === '1' ? 'Signed out of 1 other session' : `Signed out of ${detail ?? 'your'} other sessions`;
    case 'passkey_removed': return detail ? `Removed the passkey ${detail}` : 'Removed a passkey';
    case 'google_disconnected': return 'Disconnected Google sign-in';
    case 'two_step_off': return 'Turned off two-step verification';
    case 'email_updated': return 'Changed your work email';
    case 'policy_changed': return 'Changed the company’s security policy';
    case 'company_exported': return 'Exported company data';
    case 'closure_scheduled': return 'Scheduled the company closure';
    case 'closure_cancelled': return 'Cancelled the company closure';
  }
}

export const ROLE_NAME: Readonly<Record<string, string>> = Object.freeze({ admin: 'Admin', recruiter: 'Recruiter', hiring_manager: 'Hiring manager' });

/** The note under Sign-in methods, Passkeys and Two-step: adding them is the identity provider's own flow, which opens with sign-in. */
export const PROVIDER_FLOW_NOTE = 'Available when sign-in goes live.';
