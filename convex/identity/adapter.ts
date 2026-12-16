/**
 * THE IDENTITY ADAPTER (ID1). The one seam between Truthboard and an identity provider.
 *
 * Everything provider-specific sits behind this interface: which issuer's tokens are the provider's, LinkedIn sign-in,
 * SSO, organizations and invites, and the user-deleted webhook. The dev/test stand-in (`standInAdapter.ts`) implements
 * it now; the real provider's adapter replaces it in the final phase (F1) and must pass the same contract suite
 * (`adapterContract.test-helper.ts`). Nothing outside `convex/identity/` may import or name a provider (a repository
 * test enforces it).
 *
 * What the adapter is NOT: an authority. A token is reduced to a provider and subject, which `resolveSession` maps to a
 * user through the `identities` table; the role comes from `users` and company membership from `memberships`, both read
 * on every request. No role, organization, membership or "verified" claim from a provider is ever trusted.
 * Organizations and invitations here are the provider's mirror (for invite emails and sign-up), never the source of
 * membership. The real adapter makes any outbound call through `packages/egress`.
 */
import { v, type Infer } from "convex/values";

/** The providers a sign-in identity can come from. Defined here once, so no other folder needs to name one. */
export const identityProviderValidator = v.union(v.literal("stand-in"), v.literal("clerk"));
export type IdentityProviderName = Infer<typeof identityProviderValidator>;

/** Company roles an invitation may carry (spec 6b, 13a). Echoed by the provider, never read back as an authority. */
export const INVITABLE_ROLES = ["admin", "recruiter", "hiring_manager"] as const;
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

/** Runtime check: the type alone does not stop a caller passing any string. */
export const isInvitableRole = (role: unknown): role is InvitableRole => (INVITABLE_ROLES as readonly unknown[]).includes(role);

/** Name and photo are identity fields (spec 2): masked from employers until a reveal, like every identity field. */
export type LinkedInProfile = { name: string; photoUrl?: string };

export type SsoConnection = { connectionId: string; domain: string };

export type Invitation = {
  invitationId: string;
  organizationId: string;
  email: string;
  companyRole: InvitableRole;
  status: "pending" | "revoked";
  /** False for the stand-in, which never sends email. The real adapter's invite email is tested in F1. */
  emailSent: boolean;
};

/** A raw webhook delivery as it arrived: the exact body text and the headers, lower-cased. */
export type WebhookDelivery = { body: string; headers: Record<string, string> };

/** A verified, provider-neutral webhook event. Only `user.deleted` has an effect; everything else is acknowledged. */
export type IdentityEvent =
  | { type: "user.deleted"; eventId: string; subject: string; occurredAt: number }
  | { type: "ignored"; eventId: string; occurredAt: number };

export type IdentityAdapterErrorCode =
  | "invalid_email"
  | "invalid_role"
  | "organization_not_found"
  | "invitation_exists"
  | "invitation_not_found"
  // AC1
  | "invalid_session"
  | "invalid_passkey";

/** (AC1) A sign-in session as a verified token names it: the provider's session id and when the session started. */
export type SessionClaims = { sessionId: string; startedAtMs: number };

/** (AC1) A person's sign-in methods as the provider reports them. Names are the person's own labels for their devices. */
export type Passkey = { id: string; name: string; addedAt: number };
export type SignInMethods = { twoStep: boolean; google: boolean; passkeys: Passkey[] };

export class IdentityAdapterError extends Error {
  readonly code: IdentityAdapterErrorCode;
  constructor(code: IdentityAdapterErrorCode) {
    super(code);
    this.code = code;
    this.name = "IdentityAdapterError";
  }
}

export interface IdentityAdapter {
  readonly provider: IdentityProviderName;
  /** True only for the dev/test stand-in. */
  readonly isStandIn: boolean;
  /** The token issuer this provider signs with. */
  readonly issuer: string;
  /** Whether a token Convex verified came from this provider. Exact match only. */
  ownsIssuer(issuer: string): boolean;

  linkedIn: {
    /** Name and photo of a person who signed in with LinkedIn, or null. Never a profile URL, email or "verified" flag. */
    profile(subject: string): Promise<LinkedInProfile | null>;
  };

  emails: {
    /**
     * (J1) The person's email from a token Convex verified, only when the provider marks it verified (it proved the
     * person controls the address), normalized; otherwise null. Read on the server for one request (work-email domain
     * checks and invitation acceptance) and never stored as an authority: membership still comes from `memberships`.
     */
    verified(claims: { email?: unknown; emailVerified?: unknown }): string | null;
  };

  sessions: {
    /**
     * (AC1) The session id and start time from a token Convex verified, or null when the token carries no usable
     * session (no id, a malformed id, no start time, or a start more than five minutes in the future). Truthboard keeps
     * its own record of each session (`signInSessions`) and refuses any session it doesn't know, has ended, or that is
     * older than the company's session length.
     */
    fromClaims(claims: Record<string, unknown>): SessionClaims | null;
    /** (AC1) Ends a session at the provider. Idempotent. Throws `invalid_session` for a malformed id. */
    revoke(input: { subject: string; sessionId: string }): Promise<void>;
  };

  /**
   * (AC1) Sign-in methods: read and remove only. Adding a passkey, turning two-step on and connecting Google are the
   * provider's own screens, which arrive with the real adapter in F1; the adapter has no way to do them.
   */
  factors: {
    /** The person's methods, or null when the provider has nothing for this subject. */
    read(subject: string): Promise<SignInMethods | null>;
    /** Idempotent. Throws `invalid_passkey` for a malformed id. */
    removePasskey(input: { subject: string; passkeyId: string }): Promise<void>;
    /** Idempotent. */
    disconnectGoogle(input: { subject: string }): Promise<void>;
    /** Idempotent. Whether the company's policy allows it is Truthboard's check, made before this is called. */
    turnOffTwoStep(input: { subject: string }): Promise<void>;
  };

  sso: {
    /** The SSO connection for an email's exact domain, or null. No subdomain or suffix matching. */
    connectionForEmail(email: string): Promise<SsoConnection | null>;
  };

  organizations: {
    create(input: { name: string }): Promise<{ organizationId: string }>;
    /** One pending invitation per organization and email; the role must be invitable. Throws `IdentityAdapterError`. */
    invite(input: { organizationId: string; email: string; companyRole: InvitableRole }): Promise<Invitation>;
    /** Idempotent. Throws `invitation_not_found` for an unknown id. */
    revoke(input: { invitationId: string }): Promise<Invitation>;
    getInvitation(invitationId: string): Promise<Invitation | null>;
  };

  webhooks: {
    /**
     * Verifies a delivery's signature and timestamp (five minutes either way of `nowMs`) before reading anything in it,
     * then maps it to a provider-neutral event. Returns null for anything unverifiable or malformed. Replays inside the
     * window are stopped by the caller's `webhookEvents` record, not here.
     */
    verify(delivery: WebhookDelivery, nowMs: number): Promise<IdentityEvent | null>;
  };
}

/** Shared by every adapter so they agree on what a well-formed email is. Lower-cased and trimmed; null if malformed. */
export function normalizeEmail(email: string): string | null {
  const trimmed = email.trim().toLowerCase();
  if (trimmed.length > 254 || /\s/.test(trimmed)) return null;
  const at = trimmed.indexOf("@");
  if (at <= 0 || at !== trimmed.lastIndexOf("@") || at === trimmed.length - 1) return null;
  return trimmed;
}
