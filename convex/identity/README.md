# convex/identity

Sign-in identity: the identity adapter (ID1), the session, and the auth providers. Security-critical: changes here need a
separate reviewer agent and Ray's sign-off.

## What lives here

- `adapter.ts`: the identity adapter contract (types only, plus the provider validator and `normalizeEmail`). Every
  provider-specific feature sits behind it: token issuer, LinkedIn sign-in, SSO, organizations and invites, and the
  user-deleted webhook.
- `standInAdapter.ts`: the **stand-in** adapter for dev, test and e2e. It exists only where the stand-in provider is
  allowed (`TRUTHBOARD_STAND_IN_JWKS` set, never beside a production Clerk issuer), makes no outbound request and never
  sends email. Its organizations and invitations live in memory for one adapter instance, and only `admin`,
  `recruiter` and `hiring_manager` can be invited. Its webhook signing is Svix's exactly: a `whsec_<base64>` secret
  (`TRUTHBOARD_STAND_IN_WEBHOOK_SECRET`) whose decoded bytes are the HMAC key, pinned by the published Svix test vector.
- `adapterFor.ts`: picks the adapter for a provider. The real provider's adapter arrives in F1; until then asking for it
  throws (there is no fallback).
- `adapterContract.test-helper.ts`: the contract suite every adapter must pass. The stand-in runs it in
  `standInAdapter.test.ts`; F1 runs it against the real adapter on the provider's development instance.
- `authProviders.ts`: the Convex auth config, the single stand-in guard (`assertStandInAllowed`), `providerForIssuer`,
  and `sameIssuer`, the one issuer comparison that every adapter's `ownsIssuer` also uses.
- `resolveSession.ts`: the token-to-claims step. A verified token becomes a provider and subject, the `identities` link
  for that provider and subject gives the user (never the raw issuer string, so one person is one user however the
  issuer is spelled), `users` gives the role. Fails closed to anonymous for an issuer not trusted right now, a subject the
  provider reported deleted, or a link whose user is missing; two links for one person throw.
- `verifiedEmail.ts` (J1): the signed-in person's provider-verified email, through the adapter's `emails.verified`, for a
  ready session only. Convex maps an OIDC provider's `email_verified` claim to `emailVerified` but passes a custom-JWT
  issuer's claims through raw, so either name is read; only a boolean `true` counts. Authz reads it for company setup
  and invitation acceptance; it is never stored as an authority.
- `session.ts`: `current` (what the browser may know about itself) and `chooseRole` (writes the user and its link).
- `webhooks.ts`: internal-only `receive` (verify through the adapter, then record) and `record` (insert-only and
  idempotent per provider and event id).

## Rules

- Nothing outside this folder imports or names the identity provider (`scripts/identity-boundary.mjs`, run by
  `npm test`). Authorization reads only the user id and role from the session, and company membership from `memberships`
  on every request. No role, organization, membership or "verified" claim from a provider or a token is ever trusted.
- `identities` and `webhookEvents` are named only here and in `convex/authz` (`scripts/import-boundary.mjs`). This
  folder has no by-id database access and no protected tables.
- A `user.deleted` event signs the subject out for good and blocks re-registration; it deletes nothing. The deletion path
  itself (export first, then the tombstone) belongs to S6.
- Any outbound call the real adapter makes goes through `packages/egress`. No key or secret is ever in code or tests.

## Not here yet

- Where the real provider's webhook deliveries land (a Convex HTTP action, or the dormant Next.js route forwarding to
  `receive`) is decided in F1. No public route reaches `receive` today.
- Session expiry and "Sign out other sessions" belong to AC1 (build plan), which adds them to this adapter with stand-ins
  and contract tests.
- Invitations are kept and accepted in `convex/authz` (J1, `invitations`). Mirroring them to the real provider's
  organizations and invite emails arrives with F1.
