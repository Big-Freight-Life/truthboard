# convex/authz

The only code allowed to read protected tables. Status: contract, `authorize`, logs and operator grant are implemented (S3).

- `contract.ts`: the typed contract (operations, `Capability`, `Decision`, `DenyReason`). Build against this.
- `index.ts`: `authorize` (deny by default) and `candidateGate` (per-candidate checks; list reads must apply it to every row).
- `logs.ts`: insert-only, hash-chained `auditLog` and `accessLog`; `verifyChain` detects edits, deletions and reordering.
- `operators.ts`: internal-only, audited operator grant and revoke (run with deploy credentials, never from a browser). The target is named by identity provider and subject and found through the `identities` link (ID1), as the session finds it. Grant refuses a person their identity provider reported deleted (`identity_deleted`); revoke never does, so a deleted person's operator role can always be removed.
- `operatorCompanies.ts`: operator company queue, view, review, quota, suspend and reinstate. Each authorizes, writes and audits in one transaction.

The actor comes from `resolveSession` (`convex/identity`, the identity adapter's token-to-claims step): user id and role only. Nothing here imports or names the identity provider; a repository test enforces it.

## For code that needs protected data

1. Call `authorize(ctx, { op: ..., ...ids })` in the same query or mutation as the read. Convex transactions make the check and the read see one consistent state. Never pass a role, session type or company from the browser.
2. If `allowed` is false, throw `new ConvexError(FORBIDDEN)`. Never expose the `reason`.
3. Protected data readers do not exist yet: the slice that adds a protected table also adds its reader inside `convex/authz/`, taking a `Capability` argument, with a test that removing the `authorize` call breaks the read, and a mutation-sweep entry in `packages/core/scripts/mutate.py` (`MC`).
4. A grant-creation path (Plan 6) must reject any company that is not `approved`; `reinstate` also revokes grants created during a suspension, as a backstop.
5. Identity fields and source URLs are returned only by a reader that calls `authorize({ op: "employer.identity" })` in the same transaction (Plan 6).
6. The import-boundary check (`scripts/import-boundary.mjs`) rejects protected table names, aliasing of `ctx.db`, and unchecked table names outside this folder. Test files may name tables only if they define no Convex functions.

Operators: there is deliberately no candidate-data operation for them.

## Known limits (tracked)

- `verifyChain` cannot see removal of the newest entries; it returns `length` so an externally stored checkpoint can (part of the 2B design).
- Access-log pseudonymization after a candidate deletion (spec 8.3) must keep the chain verifiable; the deletion slice owns that rule.
- The stand-in auth provider (`TRUTHBOARD_STAND_IN_JWKS`) must only ever be set on isolated test deployments with no real data. The auth config refuses it beside a production Clerk issuer, but it cannot know what data a deployment holds.
