import {
  IdentityAdapterError,
  isInvitableRole,
  normalizeEmail,
  type IdentityAdapter,
  type IdentityEvent,
  type Invitation,
  type LinkedInProfile,
  type SignInMethods,
  type WebhookDelivery,
} from "./adapter";
import { assertStandInAllowed, sameIssuer, STAND_IN_ISSUER } from "./authProviders";

/**
 * STAND-IN, NOT A REAL IDENTITY PROVIDER. Dev, test and e2e only, until the real adapter replaces it in F1.
 *
 * Built only where the stand-in provider is allowed (`assertStandInAllowed`): never without TRUTHBOARD_STAND_IN_JWKS and
 * never beside a production Clerk issuer. It makes no outbound request and never sends email. Organizations and
 * invitations live in this object's memory only, so they last as long as one adapter instance (a test, or one function
 * call). Its webhook signing is the Svix (Standard Webhooks) scheme the real provider uses, byte for byte: the secret is
 * `whsec_<base64>` and the HMAC key is the decoded part, pinned by the published Svix test vector, so the same contract
 * tests apply to both.
 */
export type StandInOptions = {
  /** Svix-format signing secret (`whsec_<base64>`, at least 24 key bytes). Without one, every delivery is rejected. */
  webhookSecret?: string;
  /** Subjects that "signed in with LinkedIn", for tests. */
  linkedInProfiles?: Record<string, LinkedInProfile>;
  /** Email domain to SSO connection id, for tests. */
  ssoConnections?: Record<string, string>;
  /** (AC1) Sign-in methods per subject, for tests. Never enrolment: the stand-in can only report and remove. */
  signInMethods?: Record<string, SignInMethods>;
};

type Env = Record<string, string | undefined>;

const SECRET_PREFIX = "whsec_";
const MIN_KEY_BYTES = 24;
const TOLERANCE_SECONDS = 5 * 60;
/** (AC1) A session start further ahead of this clock than this is not trusted. */
const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;
/** (AC1) Provider session and passkey ids: short, URL-safe. */
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const validSessionId = (value: unknown): value is string => typeof value === "string" && ID_PATTERN.test(value);
const validPasskeyId = (value: unknown): value is string => typeof value === "string" && ID_PATTERN.test(value);
const copyMethods = (m: SignInMethods): SignInMethods => ({ twoStep: m.twoStep, google: m.google, passkeys: m.passkeys.map((p) => ({ id: p.id, name: p.name, addedAt: p.addedAt })) });

export function createStandInAdapter(env: Env, options: StandInOptions = {}): IdentityAdapter {
  assertStandInAllowed(env);
  const signingKey = options.webhookSecret ? parseSigningSecret(options.webhookSecret) : undefined;
  const linkedIn = new Map(Object.entries(options.linkedInProfiles ?? {}));
  const sso = new Map(Object.entries(options.ssoConnections ?? {}).map(([domain, id]) => [domain.toLowerCase(), id]));
  const organizations = new Set<string>();
  const signInMethods = new Map(Object.entries(options.signInMethods ?? {}).map(([subject, methods]) => [subject, copyMethods(methods)]));
  const endedSessions = new Set<string>();
  const invitations = new Map<string, Invitation>();
  let counter = 0;
  const nextId = (prefix: string) => `${prefix}_standin_${++counter}`;

  return {
    provider: "stand-in",
    isStandIn: true,
    issuer: STAND_IN_ISSUER,
    // The same comparison providerForIssuer uses for every provider (a test checks they agree).
    ownsIssuer: (issuer) => sameIssuer(issuer, STAND_IN_ISSUER),

    linkedIn: {
      async profile(subject) {
        const profile = linkedIn.get(subject);
        if (!profile) return null;
        // Copy only the allowed fields, whatever a test fixture holds.
        return profile.photoUrl === undefined ? { name: profile.name } : { name: profile.name, photoUrl: profile.photoUrl };
      },
    },

    emails: {
      // The stand-in token carries `email` and `email_verified` only when a local test sign-in asked for them.
      verified({ email, emailVerified }) {
        if (emailVerified !== true || typeof email !== "string") return null;
        return normalizeEmail(email);
      },
    },

    sessions: {
      // The stand-in token names its session with `sid` and the session's start, in seconds, with `sat`.
      fromClaims(claims) {
        const sessionId = claims.sid;
        const startedAt = claims.sat;
        if (!validSessionId(sessionId)) return null;
        if (typeof startedAt !== "number" || !Number.isFinite(startedAt) || startedAt <= 0) return null;
        const startedAtMs = Math.floor(startedAt) * 1000;
        if (startedAtMs > Date.now() + FUTURE_TOLERANCE_MS) return null;
        return { sessionId, startedAtMs };
      },
      async revoke({ sessionId }) {
        if (!validSessionId(sessionId)) throw new IdentityAdapterError("invalid_session");
        // Nothing to call: the stand-in's sessions are its signed cookies, which Truthboard's own record refuses.
        endedSessions.add(sessionId);
      },
    },

    factors: {
      async read(subject) {
        const methods = signInMethods.get(subject);
        return methods ? copyMethods(methods) : null;
      },
      async removePasskey({ subject, passkeyId }) {
        if (!validPasskeyId(passkeyId)) throw new IdentityAdapterError("invalid_passkey");
        const methods = signInMethods.get(subject);
        if (methods) methods.passkeys = methods.passkeys.filter((p) => p.id !== passkeyId);
      },
      async disconnectGoogle({ subject }) {
        const methods = signInMethods.get(subject);
        if (methods) methods.google = false;
      },
      async turnOffTwoStep({ subject }) {
        const methods = signInMethods.get(subject);
        if (methods) methods.twoStep = false;
      },
    },

    sso: {
      async connectionForEmail(email) {
        const normalized = normalizeEmail(email);
        if (!normalized) return null;
        const domain = normalized.slice(normalized.indexOf("@") + 1);
        const connectionId = sso.get(domain);
        return connectionId ? { connectionId, domain } : null;
      },
    },

    organizations: {
      async create() {
        const organizationId = nextId("org");
        organizations.add(organizationId);
        return { organizationId };
      },
      async invite({ organizationId, email, companyRole }) {
        if (!isInvitableRole(companyRole)) throw new IdentityAdapterError("invalid_role");
        const normalized = normalizeEmail(email);
        if (!normalized) throw new IdentityAdapterError("invalid_email");
        if (!organizations.has(organizationId)) throw new IdentityAdapterError("organization_not_found");
        for (const existing of invitations.values()) {
          if (existing.organizationId === organizationId && existing.email === normalized && existing.status === "pending") {
            throw new IdentityAdapterError("invitation_exists");
          }
        }
        const invitation: Invitation = { invitationId: nextId("inv"), organizationId, email: normalized, companyRole, status: "pending", emailSent: false };
        invitations.set(invitation.invitationId, invitation);
        return { ...invitation };
      },
      async revoke({ invitationId }) {
        const invitation = invitations.get(invitationId);
        if (!invitation) throw new IdentityAdapterError("invitation_not_found");
        const revoked: Invitation = { ...invitation, status: "revoked" };
        invitations.set(invitationId, revoked);
        return { ...revoked };
      },
      async getInvitation(invitationId) {
        const invitation = invitations.get(invitationId);
        return invitation ? { ...invitation } : null;
      },
    },

    webhooks: {
      verify: (delivery, nowMs) => (signingKey ? verifyDelivery(signingKey, delivery, nowMs) : Promise.resolve(null)),
    },
  };
}

/** Svix secret format: `whsec_` then base64; the key is the decoded bytes. Throws on anything else. */
function parseSigningSecret(secret: string): Uint8Array<ArrayBuffer> {
  const key = secret.startsWith(SECRET_PREFIX) ? decodeBase64(secret.slice(SECRET_PREFIX.length)) : null;
  if (!key || key.length < MIN_KEY_BYTES) {
    throw new Error(`The stand-in webhook signing secret must be ${SECRET_PREFIX}<base64> with at least ${MIN_KEY_BYTES} key bytes.`);
  }
  return key;
}

/** Svix: HMAC-SHA256 over `id.timestamp.body`, header `v1,<base64>` (several, space-separated, allowed). */
async function verifyDelivery(signingKey: Uint8Array<ArrayBuffer>, delivery: WebhookDelivery, nowMs: number): Promise<IdentityEvent | null> {
  const eventId = delivery.headers["webhook-id"];
  const timestamp = delivery.headers["webhook-timestamp"];
  const signatures = delivery.headers["webhook-signature"];
  if (!eventId || !timestamp || !signatures || !/^\d{1,12}$/.test(timestamp)) return null;
  const seconds = Number(timestamp);
  if (Math.abs(nowMs / 1000 - seconds) > TOLERANCE_SECONDS) return null;

  const key = await crypto.subtle.importKey("raw", signingKey, { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const signed = new TextEncoder().encode(`${eventId}.${timestamp}.${delivery.body}`);
  let verified = false;
  for (const entry of signatures.split(" ")) {
    const [version, value] = entry.split(",");
    if (version !== "v1" || !value) continue;
    const mac = decodeBase64(value);
    // crypto.subtle.verify compares in constant time.
    if (mac && (await crypto.subtle.verify("HMAC", key, mac, signed))) verified = true;
  }
  if (!verified) return null;

  let payload: unknown;
  try {
    payload = JSON.parse(delivery.body);
  } catch {
    return null;
  }
  if (!payload || typeof payload !== "object") return null;
  const { type, data } = payload as { type?: unknown; data?: unknown };
  const occurredAt = seconds * 1000;
  if (type !== "user.deleted") return { type: "ignored", eventId, occurredAt };
  const subject = data && typeof data === "object" ? (data as { id?: unknown }).id : undefined;
  if (typeof subject !== "string" || subject.length === 0) return null;
  return { type: "user.deleted", eventId, subject, occurredAt };
}

function decodeBase64(value: string): Uint8Array<ArrayBuffer> | null {
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}
