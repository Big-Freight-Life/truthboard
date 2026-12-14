# convex/authz

The only code allowed to read protected tables. Status: contract, `authorize`, logs and operator grant are implemented (S3); the rev 8 roles contract, rights matrix and instance mode are implemented (Z1).

- `contract.ts`: the typed contract (operations, `Capability`, `Decision`, `DenyReason`). Build against this.
- `index.ts`: `authorize` (deny by default) and `candidateGate` (per-candidate checks; list reads must apply it to every row). Since C4 the gate also hides a candidate until the current consent version is accepted with every point on and publication rights are attested (`consent_not_in_force`), and denies a company the candidate blocked by name (matched on core `companyNameKey`: NFKC, invisible characters removed, trimmed, case-insensitive), including a company created after the block.
- `logs.ts`: insert-only, hash-chained `auditLog` and `accessLog`; `verifyChain` detects edits, deletions and reordering.
- `operators.ts`: internal-only, audited operator grant and revoke (run with deploy credentials, never from a browser). The target is named by identity provider and subject and found through the `identities` link (ID1), as the session finds it. Grant refuses a person their identity provider reported deleted (`identity_deleted`); revoke never does, so a deleted person's operator role can always be removed.
- `operatorCompanies.ts`: operator company queue, view, review, quota, suspend and reinstate. Each authorizes, writes and audits in one transaction. Review runs only on a multiple-company instance (`single_company_instance` otherwise).
- `rights.ts` (Z1): the role-to-rights matrix (spec 6b) that company settings displays. `rights.test.ts` probes `authorize` for every role and right and fails if the matrix and the enforced rules disagree.
- `candidateAccount.ts` (C4): the candidate's own protected rows, every function taking the `candidate.self` capability that `requireCandidate` returns and acting only on its actor: profile (`candidateProfiles`), consent and the publication-rights attestation (on `candidateSettings`, each change kept in `consentHistory`), company blocks by id (only a company in the candidate's own access log; revokes that company's active grants for good), blocks by typed name (`nameBlocks`), the candidate's access log (company and kind, never the actor), requests for a human review or correction (`candidateRequests`, a Z2 table; `open` until RQ1 routes them) and the protected part of the export. Every writer first checks its capability with `requireCapability(capability, "candidate.self", {})` and `requireActor` (Z2). A block by name never reads `companies`: the answer, error and scheduled work are the same whether or not a company has that name; `applyNameBlock` (internal, scheduled) revokes the grants of companies found through `companies.by_name_key` (the company slice must set `nameKey = companyNameKey(name)` on create and rename; the gate itself matches the live name). At most 200 name blocks per candidate. Access-log entries reach the candidate with their row id, never the global `seq`.
- `notificationPrefs.ts` (C4 on Z2's `self.notifications`): the signed-in person's notification choices (`notificationPrefs`, keyed by `userId`). The reader and writer query by the capability's actor and pass every row through `onlyOwnRows`; the writer also calls `requireCapability` and `requireActor`. NT1 reads the same rows when it delivers.
- `instance.ts` (Z1): the instance company mode (`single` or `multiple`, spec 14.1) read by company approval. No recorded mode, or more than one row, means `multiple` (operator review).

## Company roles (Z1, spec 6b)

Memberships carry `admin`, `recruiter` or `hiring_manager`. `viewer` (the dropped Reviewer role) still parses but is refused by every employer operation.

- **Admins and Recruiters** review every published job of their company (per-job access for them is open, spec 13a item 5, so their `jobAccess` rows are ignored). They share, comment, draft and publish jobs (publishing needs an approved, verified company) and see results; Admins also manage settings, see the monthly summary and decide job requests.
- **Hiring managers** are job-scoped (an active `jobAccess` row). They never get `employer.maskedCandidates`, `employer.maskedCandidate` or `employer.identity`, whoever revealed the person. They see a candidate only through `employer.sharedCandidate`, which needs an active share to them for that job made by someone who is *still* an active Admin or Recruiter, plus every company, job and candidate check. They comment on shared candidates, give interview feedback when assigned to the round, and write job requests (and read their own).
- **Interview feedback** needs an active reveal grant on the job for the candidate, held by someone who is still an active Admin or Recruiter, and a round of that job. Giving it needs the round assignment; so does reading it for a hiring manager.
- **Job requests** are decided by any active Admin, unless company settings name an approver who is still an active Admin of this company: then only by them.
- **Metadata operations** (`employer.jobRequest`, `employer.companySettings`, `employer.jobs` with `access: "draft"`, `employer.resultsSummary`) carry no candidate data and do not require company approval, so an Admin keeps settings while the company is suspended; `employer.jobs` with `access: "publish"` needs an approved, verified company; `employer.results` and `employer.inviteTallies` are counts only, for a published or closed job, and their readers apply small-count suppression (core).

Readers for the new protected tables (`shares`, `comments`, `interviewRounds`, `interviewFeedback`, `jobRequests`, `companySettings`, `revealOks`, `inviteLinks`, `inviteTallies`, `reportTimes`, `jobAccess`, `instanceSettings`) land inside this folder with the slices that own the tables, each taking the matching `Capability`. Several of those tables are stubs today (`jobAccess`, `shares`, `interviewRounds`, `companySettings`, `instanceSettings`); the rest are only registered as protected names.

### Notes for the slices that add readers and writers (Z1 review)

- **A capability records exactly what was authorized.** It echoes the fields its operation's request defines (`access`, `view`, `roundId`, `hiringManagerId`, ids) and nothing else, plus what `authorize` derived (`companyId` from the job, `companyRole`, `via`). A reader or writer must act only within those fields: a `read` capability never writes, an `employer.jobRequest` `read` held by a hiring manager (`companyRole: "hiring_manager"`) shows only that person's own requests, an `ownReferral` tally shows only the caller's own link, and an `employer.share` writer records exactly `capability.hiringManagerId`.
- **Type each reader by its operation** (`Capability<"employer.sharedCandidate">`), so a share capability can never feed an identity reader.
- **Interview feedback (IV1):** the see-others'-notes-after-yours rule, tying feedback to the reveal it was given under (a later reveal starts clean), and the round's focus requirements belong in the reader.
- **Shares (HM1):** a share writer must take the `employer.share` capability, refuse a closed job, and never copy identity, profile, source or link fields into the share.
- **Counts (R3, I1):** results and tally readers apply core's small-count suppression and never return a candidate row or which link a candidate used.
- **Jobs (J2):** the publish path must use `employer.jobs` with `access: "publish"` in the same transaction as the status change.

## Rev 9 operations (Z2)

Every rev 9 slice reads and writes its tables only through these operations (the tables are registered as protected in `scripts/import-boundary.mjs` as `Z2_TABLES`, and land with their slices).

| Operation | Who | Scope the capability carries |
|---|---|---|
| `instance.settings`, `operator.aiConfig` (`area`), `operator.support`, `operator.reports`, `operator.dataRequests`, `operator.policies` | operators | none: no candidate, job, company or user |
| `employer.candidateRequest` | the job's Admins and Recruiters (never a hiring manager), every masked-read check, also after the job closes | `jobId`, `candidateId`, derived `companyId`, `via: "review"` |
| `employer.humanRating` (`give` or `read`) | whoever may see the candidate: Admins and Recruiters by review, hiring managers by share | as comments, plus `access` |
| `employer.companyDataRequests`, `employer.writingStyle`, `employer.branding`, `employer.email` | Admins of the named company (also while it is suspended: no candidate data) | `companyId`, `companyRole` |
| `self.notifications`, `self.policyAcceptance`, `self.account` | anyone signed in with a role | `userId`: the caller's, from the session |
| `public.status`, `public.policyVersions` | anyone, signed in or not; decided before the session is read | nothing: `actor` is `null` |

Guards in `guards.ts`, for the readers and writers. Each refuses with the opaque `forbidden` error; the `Refusal.rule` it carries is for tests and logs and never reaches a client.

- **`operatorRead(ctx, { op }, read)`**: every rev 9 operator reader and writer. It authorizes in the same transaction, and `read` must return `OperatorPayload`s (or `null`): a row read from a table does not type-check. The brand is a type only, so `operatorRead` also checks at runtime that every returned payload is one `operatorFields` made and froze (a list is copied once into a frozen snapshot, which is checked and returned, so a Proxy cannot swap an item afterwards); a cast, a spread or a `pickOperatorFields` result is refused. The import boundary refuses a rev 9 operator operation named anywhere except as the `op` of an `operatorRead` call (and in the contract, `authorize` and the guards), and refuses the names `OperatorPayload`, `OperatorResult` and `pickOperatorFields` outside the contract and the guards, whether written as identifiers or string literals (`g["pickOperatorFields"]`, `import { "OperatorPayload" as X }`). A name assembled at runtime is not caught by that check; `operatorRead`'s runtime check still refuses whatever such code returns.
- **`operatorFields(capability, row, fields)`**: the only way to make an `OperatorPayload`. A field must be on `OPERATOR_FIELDS` for that operation and never in `OPERATOR_NEVER`, and its value must match its kind in `OPERATOR_FIELD_KINDS`: a finite number; a database id shape (16 to 40 letters and digits: it refuses any text with a space or punctuation, so no sentence, but not every name-like token, so it is a backstop behind the allow-lists); or, for `kind`, `type`, `topic`, `status`, `outcome` and `routedTo`, a value on that operation's list in `OPERATOR_ENUMS`. No other string, object or array passes. A slice that needs another field or value changes the contract, under security review.
- **`requireCapability(capability, op, fields)`**: a writer's runtime check, e.g. `{ access: "publish" }`. The types already refuse a weaker capability (`JobPublishCapability`, `JobRequestDecideCapability`, `FeedbackGiveCapability`, `HumanRatingGiveCapability`, or `CapabilityWith<Op, Fields>`); this refuses one that arrives some other way.
- **`requireActor(capability)`**: every writer calls it; it refuses a `public.*` capability (no actor) and returns the verified caller.
- **`onlyOwnRows(capability, rows)`** for `self.*` readers and **`onlyCompanyRows(capability, rows)`** for employer readers: a backstop after the indexed query on `capability.userId` or `capability.companyId`.

Request fields with a fixed set of values (`access`, `view`, `area`) are checked against `REQUEST_ENUMS` before anything else: any other value is refused with `invalid_request`.

Notes for the rev 9 slices:

- **Reviewer checklist: every employer and self writer calls `requireCapability` (for the operation and its `access`) and `requireActor` before it writes.** Reject a writer that takes a bare `Capability`, or that trusts `capability.access` or `capability.actor` without these checks.

- **Interview feedback closes with the job** (`jobOpenForCandidates`), as do comments, shares and human ratings: intended. **Candidate requests are the exception**: a closed job's requests stay answerable (their deadline is legal), with every other check (company approved and verified, membership, review only, blocks, hiding, deletion, eligibility). A draft job is never open.
- **Candidate requests (RQ1)** are handled from the masked view; the operator's oversight of employer-routed requests is `operator.dataRequests` through `operatorFields`.
- **Human ratings (HR1):** `give` lets the writer change only rows whose rater is `capability.actor.userId`; the reader hides teammates' ratings until the caller has rated.
- **Self rows:** readers query by `capability.userId`, never by an id from the browser. A signed-in person who has not chosen a role yet gets no `self.*` operation.
- **Writing style** is read by the job description assistant on the server; `employer.writingStyle` is the settings tab.
- **Rights matrix:** `rights.test.ts` fails if any operation `authorize` knows is never probed, so a new operation must say which roles may use it.

The actor comes from `resolveSession` (`convex/identity`, the identity adapter's token-to-claims step): user id and role only. Nothing here imports or names the identity provider; a repository test enforces it.

## For code that needs protected data

1. Call `authorize(ctx, { op: ..., ...ids })` in the same query or mutation as the read. Convex transactions make the check and the read see one consistent state. Never pass a role, session type or company from the browser.
2. If `allowed` is false, throw `new ConvexError(FORBIDDEN)`. Never expose the `reason`.
3. Protected data readers do not exist yet: the slice that adds a protected table also adds its reader inside `convex/authz/`, taking a `Capability` argument, with a test that removing the `authorize` call breaks the read, and a mutation-sweep entry in `packages/core/scripts/mutate.py` (`MC`).
4. A grant-creation path (Plan 6) must reject any company that is not `approved`; `reinstate` also revokes grants created during a suspension, as a backstop.
5. Identity fields and source URLs are returned only by a reader that calls `authorize({ op: "employer.identity" })` in the same transaction (Plan 6).
6. The import-boundary check (`scripts/import-boundary.mjs`) rejects protected table names, aliasing of `ctx.db`, and unchecked table names outside this folder. Test files may name tables only if they define no Convex functions.

Operators: there is deliberately no candidate-data operation for them, and rev 9 operator payloads go through `operatorFields`.

## Schema, indexes and migrations (SC1)

- **One schema per domain:** `convex/identity/schema.ts`, `convex/authz/schema.ts` and `convex/candidate/schema.ts` each export their tables; `convex/schema.ts` composes them with `composeTables`, which refuses a table two domains define (a plain spread would let the later one silently replace it). `convex/schema.test.ts` pins that every authz table is protected and that no other domain defines a protected table. A new domain adds `convex/<domain>/schema.ts` and one line in `convex/schema.ts`.
- **Every query uses an index:** `findUnindexedQueries` (in `scripts/import-boundary.mjs`, run by the scripts tests) refuses any `db.query(...)` in `convex/` that is not followed directly by `.withIndex(...)` or `.withSearchIndex(...)`. "The database" is anything named `db`, `<x>.db`, any variable assigned or destructured from one, and the `db.table("t").query()` form. Test-only setup that defines no Convex function is not checked.
- **Protected reads are bounded:** `findUnboundedReads` also requires a read of a protected table (or of a table named by a variable) to have an index range, a search or a limit (`.take`, `.first`, `.unique`, `.paginate`). An intended full read puts `// full-read: <reason>` on the line of its `.query(` call; `listFullReads` lists them, and a repository test pins the list (today: the two log chain reads, migration status and the operator's whole company queue), so a new one shows up in review.
- **Migrations** live in `migrations.ts`, because only authz may write protected tables:
  - A migration has an id `YYYY-MM-DD-NN-name` and a `batch(ctx, { cursor, batchSize, dryRun })` that handles one page and returns `{ cursor, done, changed }`. It must be idempotent: skip and do not count a row that is already migrated.
  - Add it to the end of `MIGRATIONS` (ids unique and in order; `checkRegistry` enforces it) with its own test. Being in the registry also puts it in the run-twice test and the CI check.
  - Each batch and its record in the protected `migrations` table commit together, so a stopped run resumes from the recorded cursor. A batch that is not done must move the cursor.
  - A dry run gets a database whose writes throw (`dry_run_write`), so a migration that forgets `dryRun` fails instead of writing. A real run's database refuses writes to `auditLog`, `accessLog` and `migrations` (`migration_write_refused`): only the runner writes the record, and logs go through `appendAudit`/`appendAccess`.
  - A finished real run is never run again and writes one audit entry (actor `system`, action `migration.done`, with version, name and total change count in `reason`). A new dry run resets its record first, whatever its status, so it reports the full count.
  - All migration functions are internal. An operator runs them with `npx convex run authz/migrations:runAll '{"dryRun": true}'` (then `false`), or one with `authz/migrations:run`; `authz/migrations:status` lists the records.
  - CI runs every registered migration twice against the seeded local deployment (`scripts/ci/migrations-twice.sh`): dry run, run, run again (must be skipped), then a fresh dry run (must find nothing left to change). The production registry is empty, so the script opts the local deployment into a TEST-ONLY smoke migration (`migrationSmoke.ts`: registered only with `TRUTHBOARD_MIGRATION_SMOKE=1`, a loopback deployment URL and no real issuer) and imports companies for it to change; it fails if no migration ran or nothing changed.
- Schema freeze still waits on S6.

## Rate limits (RL1)

- `rateLimit.ts` is the one rate-limit module: a token bucket per use and subject over the protected `rateBuckets` table (key, tokens, updated at, full at). A use has a capacity (the burst) and a refill interval (one token per interval, continuously); a bucket starts full, and a refused take changes nothing.
- The stored key is a SHA-256 hash of the use and the subject (a user id, an email, a token id), so the table holds no email, token or id. The module reads and writes only `rateBuckets` (a test checks its source), so a limit can never depend on who the subject is: no role, no candidate attribute.
- To limit something, add its use to `RATE_LIMITS` (`area.action`, with its numbers and a test) and call `enforceRateLimit(ctx, use, subject)` in the same mutation as the action. A refused request throws `ConvexError({ code: "rate_limited", message, retryAfterSeconds })` with a plain message ("Too many attempts. Try again in about 20 minutes.", rounded up, never under 1 minute): show it, never drop the request silently. The message is the same for every use, subject and outcome, so it never reveals whether an account or email exists. A caller keeps that true by taking tokens before any lookup of the subject, and by limiting a subject that does not exist exactly as one that does.
- A bucket records when it will be full again (`fullAt`, rounded up). From then on a take treats it as full, the same as no bucket, so deleting it never changes the next decision (a test checks this over a fixed random walk). `sweepRateBuckets` (internal) deletes full buckets in bounded batches (default 100, at most 500) through the `by_full_at` index and says whether more remain; JOB1 schedules it. The index is on `fullAt`, not `updatedAt`, because the time to refill differs by use and the hashed key does not say which use a bucket belongs to.
- The take runs in the caller's transaction, so concurrent takes never overspend. Tests check this in convex-test, and CI checks it on the real local backend (`scripts/ci/rate-limit-concurrency.sh`: 40 takes at once from a bucket of 10 grant exactly 10) through the TEST-ONLY `rateLimitSmoke.ts`, which refuses unless `TRUTHBOARD_RATE_LIMIT_SMOKE=1` on a loopback deployment with no real issuer.
- `RATE_LIMITS` is empty until a caller exists: agent tokens (M1), the public forms (`#/privacy/request` email codes in DR1, support in SP1, reports and takedown in RP1) and proof-link opens (X2) each add theirs. Stand-in sign-in runs in the web app's test-only route, not in Convex. The reveal cap stays R2's transactional counter.

## Known limits (tracked)

- `verifyChain` cannot see removal of the newest entries; it returns `length` so an externally stored checkpoint can (part of the 2B design).
- Access-log pseudonymization after a candidate deletion (spec 8.3) must keep the chain verifiable; the deletion slice owns that rule.
- The stand-in auth provider (`TRUTHBOARD_STAND_IN_JWKS`) must only ever be set on isolated test deployments with no real data. The auth config refuses it beside a production Clerk issuer, but it cannot know what data a deployment holds.
