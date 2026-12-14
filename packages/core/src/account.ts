/**
 * Candidate account settings that are product rules (build plan C4): notification choices and requests for a human
 * review or a correction. Delivery is NT1's and routing to employers is RQ1's; these are the shapes they read.
 */
import { visibleText } from "./consent";

/** Kinds of update a candidate chooses channels for. Reveals and other always-sent notices are not choosable. */
export const NOTIFICATION_KINDS = ["updates", "replies", "policy", "invites"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];
export type NotificationChannels = { readonly app: boolean; readonly email: boolean };
export type NotificationPrefs = { readonly [K in NotificationKind]: NotificationChannels };

const channels = (app: boolean, email: boolean): NotificationChannels => Object.freeze({ app, email });

/** What a candidate gets until they choose: everything in the app, and email for all but policy updates. */
export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = Object.freeze({
  updates: channels(true, true),
  replies: channels(true, true),
  policy: channels(true, false),
  invites: channels(true, true),
});

/** What a candidate may ask for: a person to review a decision, or a correction to their record. */
export const REQUEST_TYPES = ["review", "correct"] as const;
export type RequestType = (typeof REQUEST_TYPES)[number];

/** Open requests a candidate may have at once; more wait until one is answered (refused with `request_limit`). */
export const MAX_OPEN_REQUESTS = 50;

export const MIN_REQUEST_DETAIL = 10;
export const MAX_REQUEST_DETAIL = 2000;

/** The detail of a request: enough visible text for a reviewer to act on, within the cap (code points). */
export function requestProblem(detail: string): "detail_too_short" | "detail_too_long" | null {
  const length = Array.from(visibleText(detail)).length;
  if (length < MIN_REQUEST_DETAIL) return "detail_too_short";
  if (length > MAX_REQUEST_DETAIL) return "detail_too_long";
  return null;
}
