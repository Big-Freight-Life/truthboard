# convex/identity

Sign-in identity: the identity adapter (ID1), the session, and the auth providers. Security-critical: changes here need a
separate reviewer agent and Ray's sign-off.

## What lives here

- `adapter.ts`: the identity adapter contract (types only, plus the provider validator and `normalizeEmail`). Every
  provider-specific feature sits behind it: token issuer, LinkedIn sign-in, SSO, organizations and invites, and the
  user-deleted webhook.
- `standInAdapter.ts`: the **stand-in** adapter for dev, test and e2e. It exists only where the stand-in provider is
  allowed (`TRUTHBOARD_STAND_IN_JWKS` set, never beside a production Clerk issuer), makes no outbound request and never
  sends email. Its organizations and invitations live in memory for one adapter instance.
- `adapterFor.ts`: picks the adapter for a provider. The real provider's adapter arrives in F1; until then asking for it
  throws (there is no fallback).
- `adapterContract.test-helper.ts`: the contract suite every adapter must pass. The stand-in runs it in
  `standInAdapter.test.ts`; F1 runs it against the real adapter on the provider's development instance.
- `authProviders.ts`: the Convex auth config, the single stand-in guard (`assertStandInAllowed`) and `providerForIssuer`.
- `resolveSession.ts`: the token-to-claims step. A verified token becomes a provider and subject, the `identities` link
  gives the user, `users` gives the role. Fails closed to anonymous for an issuer not trusted right now, a subject the
  provider reported deleted, or an inconsistent link.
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
- Session expiry and "Sign out other sessions" (AC1) will be added to the adapter by AC1.
- Persistence for organizations and invitations, and invitation acceptance, arrive with J1.
